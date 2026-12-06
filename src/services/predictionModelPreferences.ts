import {DEFAULT_PREDICTION_MODEL_IDS,PREDICTION_MODELS} from './predictionModelCatalog';

const PREDICTION_STORAGE_KEY='tradingcore:prediction-models:v2';
const PREDICTION_LEGACY_STORAGE_KEY='tradingcore_prediction_models';

export function getSavedPredictionModelIds():string[]{
  try{
    if(typeof window==='undefined')return [...DEFAULT_PREDICTION_MODEL_IDS];
    const current=window.localStorage.getItem(PREDICTION_STORAGE_KEY);
    const legacy=window.localStorage.getItem(PREDICTION_LEGACY_STORAGE_KEY);
    const raw=current??legacy;
    const parsed:unknown=raw?JSON.parse(raw):DEFAULT_PREDICTION_MODEL_IDS;
    if(!current&&legacy)window.localStorage.setItem(PREDICTION_STORAGE_KEY,legacy);
    const valid=new Set(PREDICTION_MODELS.map(model=>model.id));
    const ids=Array.isArray(parsed)?parsed.filter((id):id is string=>typeof id==='string'&&valid.has(id)):[];
    return ids.length?ids:[...DEFAULT_PREDICTION_MODEL_IDS];
  }catch{
    return [...DEFAULT_PREDICTION_MODEL_IDS];
  }
}

export function savePredictionModelIds(ids:string[]):void{
  try{
    if(typeof window==='undefined')return;
    const valid=new Set(PREDICTION_MODELS.map(model=>model.id));
    const sanitized=[...new Set(ids.filter(id=>valid.has(id)))];
    window.localStorage.setItem(PREDICTION_STORAGE_KEY,JSON.stringify(sanitized));
    window.dispatchEvent(new CustomEvent('tradingcore:prediction-models-changed',{detail:sanitized}));
  }catch{
    // Storage can be unavailable in private browsing or embedded contexts.
  }
}
