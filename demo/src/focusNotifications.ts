import {NATIVE,native} from './runtime';

/** Mirror a running focus timer to Android so it can finish while the WebView is suspended. */
export function scheduleFocusNotification(scope:string,endAt:number){
  if(!NATIVE||!scope||!Number.isFinite(endAt)||endAt<=Date.now())return;
  void native('scheduleFocusTimer',{scope,endAt:Math.round(endAt)}).catch(()=>{});
}

export function cancelFocusNotification(scope:string){
  if(!NATIVE||!scope)return;
  void native('cancelFocusTimer',{scope}).catch(()=>{});
}
