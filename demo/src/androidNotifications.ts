import {useEffect,useRef,useState} from 'react';
import {NATIVE,native} from './runtime';

const eventName='canvas-android-notifications';
type ChannelStatus='not-created'|'enabled'|'blocked';
export interface AndroidNotificationStatus {
  permissionGranted:boolean;
  appEnabled:boolean;
  deadlineChannel:ChannelStatus;
  aiChannel:ChannelStatus;
  deadline:
    | {state:'no-account'|'not-synced'}
    | {state:'disabled'|'inexact'|'partial';registeredCount:number;failedCount:number;syncedAt:number};
}
export type NotificationTarget={kind:'assignment'|'ai';id:string};
type Status=AndroidNotificationStatus|null|undefined;

export async function requestAndroidNotifications():Promise<Status|'settings'> {
  if(!NATIVE)return null;
  const result=await native<AndroidNotificationStatus|{action:'settings'}|null>('requestNotificationAccess');
  if(result && 'action' in result)return result.action;
  window.dispatchEvent(new Event(eventName));
  return result;
}

export function useAndroidNotificationStatus(open:boolean,scope:string):Status {
  const [snapshot,setSnapshot]=useState<{scope:string;value:Status}>();
  useEffect(()=>{
    if(!NATIVE||!open)return;
    let active=true,ticket=0;
    const read=()=>{
      if(document.hidden)return;
      const request=++ticket;
      void native<AndroidNotificationStatus|null>('notificationStatus').then(value=>{
        if(active&&request===ticket)setSnapshot({scope,value});
      }).catch(()=>{if(active&&request===ticket)setSnapshot({scope,value:undefined});});
    };
    read();
    document.addEventListener('visibilitychange',read);
    window.addEventListener(eventName,read);
    return()=>{active=false;document.removeEventListener('visibilitychange',read);window.removeEventListener(eventName,read);};
  },[open,scope]);
  return !NATIVE?null:snapshot?.scope===scope?snapshot.value:undefined;
}

export function useAndroidNotificationTarget(scope:string,onTarget:(target:NotificationTarget)=>void){
  const handler=useRef(onTarget);handler.current=onTarget;
  const probe=useRef<{scope:string;running:boolean;again:boolean;live:boolean}>();
  useEffect(()=>{
    if(!NATIVE||scope==='anonymous')return;
    const current=probe.current?.scope===scope?probe.current:{scope,running:false,again:false,live:false};
    probe.current=current;current.live=true;
    const read=()=>{
      if(document.hidden)return;
      if(current.running){current.again=true;return;}
      current.running=true;
      void native<Partial<NotificationTarget>|null>('takeNotificationTarget',{scope}).then(target=>{
        if(current.live&&probe.current===current&&typeof target?.id==='string'&&(target.kind==='assignment'||target.kind==='ai')){
          handler.current({kind:target.kind,id:target.id});
        }
      }).catch(()=>{}).finally(()=>{
        current.running=false;
        if(current.again&&current.live){current.again=false;read();}
      });
    };
    read();
    document.addEventListener('visibilitychange',read);
    window.addEventListener(eventName,read);
    return()=>{current.live=false;document.removeEventListener('visibilitychange',read);window.removeEventListener(eventName,read);};
  },[scope]);
}

export function notificationPermissionText(status:Status,channel:'deadline'|'ai'){
  if(status===null)return '此平台不提供 Android 系统通知';
  if(status===undefined)return '系统通知状态暂不可查';
  if(!status.permissionGranted)return 'Android 通知权限未授权，站内提醒仍可用';
  if(!status.appEnabled)return '系统已关闭本应用通知，站内提醒仍可用';
  const state=channel==='deadline'?status.deadlineChannel:status.aiChannel;
  if(state==='blocked')return '系统已关闭此类通知，站内提醒仍可用';
  if(state==='not-created')return '系统允许通知；此通知渠道尚未创建';
  return '系统允许此类通知';
}

export function deadlineScheduleText(status:Status){
  if(status===null)return '';
  const schedule=status?.deadline;
  if(!schedule)return '截止提醒排程暂不可查';
  switch(schedule.state){
    case 'no-account':return '连接账号后可查看截止提醒排程';
    case 'not-synced':return '尚无可核实的截止提醒排程';
    case 'disabled':return '截止提醒已在应用内关闭';
    case 'partial':return `本机登记 ${schedule.registeredCount} 条，${schedule.failedCount} 条排程失败；系统省电可能推迟提醒`;
    case 'inexact':return schedule.registeredCount?`本机登记 ${schedule.registeredCount} 条非精确提醒；系统省电可能推迟提醒`:'本机暂未登记待触发的截止提醒';
  }
}
