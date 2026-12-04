import { CoreEventBus, coreEventBus, type CoreEventMap } from '../core/event/eventBus';
import {
  CoreSpiritAlertRuntime,
  coreSpiritAlertFromRuntimeEvent,
  type CoreSpiritAlertDelivery,
  type CoreSpiritAlertEvent,
  type CoreSpiritAlertOutboxStore,
  type CoreSpiritAlertHostContext,
} from './alertDelivery';
import { IndexedDbCoreSpiritAlertOutboxStore } from './alertOutboxIndexedDb';

export type CoreSpiritAlertDeliveryProvider=(event:CoreSpiritAlertEvent,idempotencyKey:string)=>Promise<void>|void;

/**
 * Default browser integration: publish a durable-delivery event for the
 * application's notification UI and show a native notification when the user
 * has already granted permission. Permission is never requested implicitly.
 */
export const browserCoreSpiritAlertProvider:CoreSpiritAlertDeliveryProvider=async(event,idempotencyKey)=>{
  if(typeof window==='undefined')return;
  window.dispatchEvent(new CustomEvent('tco:corespirit-alert-delivered',{detail:{event,idempotencyKey}}));
  if(typeof Notification!=='undefined'&&Notification.permission==='granted'){
    const notification=new Notification(event.conditionTitle||'TradingCoreOS alert',{
      body:event.message||event.symbol+' '+event.timeframe+' alert',
      tag:event.id,
      // Some TS DOM lib versions omit the modern renotify option.
      ...({ renotify:false } as Record<string,unknown>),
      data:{eventId:event.id,idempotencyKey},
    });
    notification.onclick=()=>{window.focus();notification.close();};
  }
};

export class CoreSpiritAlertApplicationService{
  private runtime?:CoreSpiritAlertRuntime;
  private unsubscribe?:()=>void;
  private intervalId?:number;
  private onlineHandler?:()=>void;
  private visibilityHandler?:()=>void;
  private flushing?:Promise<unknown>;
  private readonly providers=new Set<CoreSpiritAlertDeliveryProvider>([browserCoreSpiritAlertProvider]);

  constructor(
    private readonly store?:CoreSpiritAlertOutboxStore,
    private readonly bus:CoreEventBus=coreEventBus,
  ){}

  registerProvider(provider:CoreSpiritAlertDeliveryProvider):()=>void{
    this.providers.add(provider);
    return ()=>this.providers.delete(provider);
  }

  async requestBrowserPermission():Promise<NotificationPermission|'unsupported'>{
    if(typeof Notification==='undefined'||typeof Notification.requestPermission!=='function')return 'unsupported';
    return Notification.requestPermission();
  }

  start(polling=true):boolean{
    if(this.unsubscribe)return true;
    let store=this.store;
    if(!store){
      if(typeof window==='undefined'||!window.indexedDB)return false;
      store=new IndexedDbCoreSpiritAlertOutboxStore(window.indexedDB);
    }
    const deliver:CoreSpiritAlertDelivery=async(event,key)=>{
      // Every provider receives the same stable idempotency key. Remote
      // integrations must persist that key to make retries safe on their side.
      for(const provider of this.providers)await provider(event,key);
    };
    this.runtime=new CoreSpiritAlertRuntime(store,deliver,5,1_000,30_000);
    this.unsubscribe=this.bus.on('script.alert',event=>{void this.ingest(event).catch(error=>{
      console.error('[TradingCore] CoreSpirit alert could not be persisted.',error);
    });});
    if(polling&&typeof window!=='undefined'){
      const flush=()=>{void this.flush().catch(error=>console.error('[TradingCore] CoreSpirit alert delivery worker failed.',error));};
      this.intervalId=window.setInterval(flush,2_500);
      this.onlineHandler=flush;
      window.addEventListener('online',flush);
      this.visibilityHandler=()=>{if(document.visibilityState==='visible')flush();};
      document.addEventListener('visibilitychange',this.visibilityHandler);
      flush();
    }
    return true;
  }

  stop():void{
    this.unsubscribe?.();
    this.unsubscribe=undefined;
    if(typeof window!=='undefined'&&this.intervalId!==undefined)window.clearInterval(this.intervalId);
    this.intervalId=undefined;
    if(typeof window!=='undefined'&&this.onlineHandler)window.removeEventListener('online',this.onlineHandler);
    if(typeof document!=='undefined'&&this.visibilityHandler)document.removeEventListener('visibilitychange',this.visibilityHandler);
    this.onlineHandler=undefined;
    this.visibilityHandler=undefined;
  }

  async ingest(event:CoreEventMap['script.alert']):Promise<boolean>{
    if(!this.runtime)throw new Error('CoreSpirit alert service must be started before ingesting events.');
    const payload=event.payload??{};
    const hostContext=payload.hostContext;
    if(!hostContext||typeof hostContext!=='object'||Array.isArray(hostContext))
      throw new Error('Alert event is missing its host-stamped script revision, market identity and execution context.');
    const context=hostContext as unknown as CoreSpiritAlertHostContext;
    const durableEvent=coreSpiritAlertFromRuntimeEvent({
      scriptId:event.scriptId,time:event.time,payload,sequence:event.sequence,
    },context);
    const inserted=await this.runtime.enqueue(durableEvent);
    if(inserted)void this.flush().catch(error=>console.error('[TradingCore] CoreSpirit alert flush failed.',error));
    return inserted;
  }

  async flush(now=Date.now(),limit=100):Promise<Readonly<{delivered:number;retried:number;failed:number}>>{
    if(!this.runtime)throw new Error('CoreSpirit alert service has not started.');
    if(this.flushing) return this.flushing as Promise<Readonly<{delivered:number;retried:number;failed:number}>>;
    const running=this.runtime.flush(now,limit);
    this.flushing=running;
    try{return await running;}
    finally{if(this.flushing===running)this.flushing=undefined;}
  }

  async history(limit=100){
    if(!this.runtime)throw new Error('CoreSpirit alert service has not started.');
    return this.runtime.history(limit);
  }
}

export const coreSpiritAlertService=new CoreSpiritAlertApplicationService();
