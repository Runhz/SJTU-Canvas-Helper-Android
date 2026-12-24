import {studyPreferences,type StudyPreferences} from './study';
import {listWorkspaceRecords,writeWorkspaceRecord} from './workspaceStore';

export const studyPreferenceKind='studyPreferences';
export const studyPreferencesChanged='canvas-study-preferences-changed';
const fields=['term','ignoredAssignments','hiddenAssignments','hiddenCourses','pinnedCourses'] as const satisfies readonly (keyof StudyPreferences)[];
type Field=typeof fields[number];
export interface StudyPreferencesChange {scope:string;source:'local'|'sync'|'agent'}

export const isStudyPreferenceId=(id:unknown):id is Field=>fields.some(field=>field===id);
const numeric=/^[0-9]{1,20}$/;
const assignment=/^[0-9]{1,20}:[0-9]{1,20}$/;

export function projectStudyPreference(id:unknown,raw:unknown){
  if(!isStudyPreferenceId(id)||!raw||typeof raw!=='object'||Array.isArray(raw))return undefined;
  const {version,value}=raw as {version?:unknown;value?:unknown};
  if(version!==1)return undefined;
  if(id==='term')return typeof value==='string'&&(['current','all','unknown'].includes(value)||numeric.test(value))?{version:1,value}:undefined;
  const shape=id==='ignoredAssignments'||id==='hiddenAssignments'?assignment:numeric;
  if(!Array.isArray(value)||value.length>256||new Set(value).size!==value.length)return undefined;
  if(!Array.from(value).every((item):item is string=>typeof item==='string'&&shape.test(item)))return undefined;
  return {version:1,value:[...value] as string[]};
}

export function notifyStudyPreferences(scope:string,source:StudyPreferencesChange['source']){
  window.dispatchEvent(new CustomEvent<StudyPreferencesChange>(studyPreferencesChanged,{detail:{scope,source}}));
}

export function overlayStudyPreferences(base:Partial<StudyPreferences>|undefined,rows:readonly {id:string;value:unknown}[]){
  const prefs=studyPreferences(base);
  for(const {id,value} of rows){
    if(!isStudyPreferenceId(id))continue;
    const field=projectStudyPreference(id,value)?.value;
    if(id==='term'&&typeof field==='string')prefs.term=field;
    if(id!=='term'&&Array.isArray(field))prefs[id]=field;
  }
  return prefs;
}

export const readStudyPreferences=(scope:string)=>listWorkspaceRecords(scope,studyPreferenceKind);

/** Only deliberate edits create rows; hydration and downloads never run this writer. */
export async function saveStudyPreferenceEdits(scope:string,before:StudyPreferences,after:StudyPreferences){
  const writes=fields.flatMap(id=>{
    if(JSON.stringify(before[id])===JSON.stringify(after[id]))return [];
    const value=projectStudyPreference(id,{version:1,value:after[id]});
    return value?[writeWorkspaceRecord(scope,studyPreferenceKind,id,value)]:[];
  });
  if(!writes.length)return;
  await Promise.all(writes);
  notifyStudyPreferences(scope,'local');
}
