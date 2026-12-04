import type { CoreSpiritAlertOutboxRecord, CoreSpiritAlertOutboxStore } from './alertDelivery';

const DATABASE_NAME='tradingcoreos-core-spirit-alerts';
const DATABASE_VERSION=1;
const OUTBOX_STORE='outbox';

/**
 * Browser-persistent alert outbox. IndexedDB read/write transactions serialize
 * lease claims across tabs, so two open workspaces cannot deliver the same
 * pending record concurrently. Terminal history is pruned before pending
 * records are ever discarded.
 */
export class IndexedDbCoreSpiritAlertOutboxStore implements CoreSpiritAlertOutboxStore {
  private databasePromise?:Promise<IDBDatabase>;

  constructor(
    private readonly factory:IDBFactory,
    private readonly databaseName=DATABASE_NAME,
    private readonly maxRecords=10_000,
  ) {
    if(!factory || typeof factory.open!=='function')throw new Error('IndexedDB is required for persistent CoreSpirit alert delivery.');
    if(!Number.isSafeInteger(maxRecords)||maxRecords<100||maxRecords>100_000)throw new Error('Alert outbox capacity must be between 100 and 100,000 records.');
  }

  private database():Promise<IDBDatabase>{
    if(this.databasePromise)return this.databasePromise;
    this.databasePromise=new Promise<IDBDatabase>((resolve,reject)=>{
      const request=this.factory.open(this.databaseName,DATABASE_VERSION);
      request.onupgradeneeded=()=>{
        const database=request.result;
        if(!database.objectStoreNames.contains(OUTBOX_STORE)){
          const store=database.createObjectStore(OUTBOX_STORE,{keyPath:'key'});
          store.createIndex('createdAt','event.createdAt',{unique:false});
          store.createIndex('status','status',{unique:false});
        }
      };
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error??new Error('Could not open the CoreSpirit alert outbox.'));
      request.onblocked=()=>reject(new Error('CoreSpirit alert outbox upgrade is blocked by another open tab.'));
    }).catch(error=>{this.databasePromise=undefined;throw error;});
    return this.databasePromise;
  }

  async putIfAbsent(record:CoreSpiritAlertOutboxRecord):Promise<boolean>{
    const database=await this.database();
    return new Promise((resolve,reject)=>{
      let inserted=false,capacityError:Error|undefined;
      const transaction=database.transaction(OUTBOX_STORE,'readwrite');
      const store=transaction.objectStore(OUTBOX_STORE);
      const request=store.getAll();
      request.onsuccess=()=>{
        const records=request.result as CoreSpiritAlertOutboxRecord[];
        if(records.some(existing=>existing.key===record.key))return;
        if(records.length>=this.maxRecords){
          const removable=records
            .filter(existing=>existing.status==='delivered'||existing.status==='failed')
            .sort((a,b)=>a.event.createdAt-b.event.createdAt);
          const needed=records.length-this.maxRecords+1;
          if(removable.length<needed){
            capacityError=new Error('CoreSpirit alert outbox is full; pending alerts were preserved and the new alert was not dropped silently.');
            transaction.abort();
            return;
          }
          for(const old of removable.slice(0,needed))store.delete(old.key);
        }
        store.add(record);
        inserted=true;
      };
      request.onerror=()=>{capacityError=request.error??new Error('Could not inspect alert outbox capacity.');transaction.abort();};
      transaction.oncomplete=()=>resolve(inserted);
      transaction.onabort=()=>reject(capacityError??transaction.error??new Error('Alert outbox insert transaction was aborted.'));
      transaction.onerror=()=>reject(capacityError??transaction.error??new Error('Alert outbox insert transaction failed.'));
    });
  }

  async claimPending(now:number,limit:number,leaseMs:number):Promise<readonly CoreSpiritAlertOutboxRecord[]>{
    if(!Number.isFinite(now)||!Number.isSafeInteger(limit)||limit<1||limit>1000||!Number.isSafeInteger(leaseMs)||leaseMs<1000)
      throw new Error('Alert outbox lease claim bounds are invalid.');
    const database=await this.database();
    return new Promise((resolve,reject)=>{
      let claimed:CoreSpiritAlertOutboxRecord[]=[];
      const transaction=database.transaction(OUTBOX_STORE,'readwrite');
      const store=transaction.objectStore(OUTBOX_STORE);
      const request=store.getAll();
      request.onsuccess=()=>{
        const ready=(request.result as CoreSpiritAlertOutboxRecord[])
          .filter(record=>(record.status==='pending'&&record.nextAttemptAt<=now)||
            (record.status==='delivering'&&(record.leaseUntil??0)<=now))
          .sort((a,b)=>a.nextAttemptAt-b.nextAttemptAt||a.event.createdAt-b.event.createdAt)
          .slice(0,limit);
        claimed=ready.map(record=>Object.freeze({...record,status:'delivering' as const,leaseUntil:now+leaseMs}));
        for(const record of claimed)store.put(record);
      };
      request.onerror=()=>transaction.abort();
      transaction.oncomplete=()=>resolve(Object.freeze(claimed));
      transaction.onabort=()=>reject(transaction.error??request.error??new Error('Alert outbox lease transaction was aborted.'));
      transaction.onerror=()=>reject(transaction.error??new Error('Alert outbox lease transaction failed.'));
    });
  }

  async update(record:CoreSpiritAlertOutboxRecord):Promise<void>{
    const database=await this.database();
    await new Promise<void>((resolve,reject)=>{
      const transaction=database.transaction(OUTBOX_STORE,'readwrite');
      transaction.objectStore(OUTBOX_STORE).put(record);
      transaction.oncomplete=()=>resolve();
      transaction.onabort=()=>reject(transaction.error??new Error('Alert outbox update was aborted.'));
      transaction.onerror=()=>reject(transaction.error??new Error('Alert outbox update failed.'));
    });
  }

  async listRecent(limit:number):Promise<readonly CoreSpiritAlertOutboxRecord[]>{
    if(!Number.isSafeInteger(limit)||limit<1||limit>1000)throw new Error('Alert history limit must be from 1 to 1,000.');
    const database=await this.database();
    return new Promise((resolve,reject)=>{
      const transaction=database.transaction(OUTBOX_STORE,'readonly');
      const request=transaction.objectStore(OUTBOX_STORE).getAll();
      request.onsuccess=()=>{
        const records=(request.result as CoreSpiritAlertOutboxRecord[])
          .sort((a,b)=>b.event.createdAt-a.event.createdAt)
          .slice(0,limit);
        resolve(Object.freeze(records));
      };
      request.onerror=()=>reject(request.error??new Error('Could not read CoreSpirit alert history.'));
      transaction.onabort=()=>reject(transaction.error??new Error('Alert history transaction was aborted.'));
    });
  }

  async close():Promise<void>{
    const database=await this.database();
    database.close();
    this.databasePromise=undefined;
  }
}
