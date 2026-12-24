import 'fake-indexeddb/auto';
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {defaultStudy} from './study';
import {DEFAULT_REMINDERS} from './domain';
import {accountScope} from './pageMemory';
import {useLiveCanvas} from './useLiveCanvas';
import * as runtime from './runtime';
import {commitStrictWorkspaceRows,readStrictWorkspaceRows,writeWorkspaceSnapshot} from './workspaceStore';
import * as workspaceStore from './workspaceStore';
import {notifyStudyPreferences,overlayStudyPreferences,projectStudyPreference,readStudyPreferences,saveStudyPreferenceEdits,studyPreferenceKind,studyPreferencesChanged,type StudyPreferencesChange} from './androidStudyPreferences';

vi.mock('./runtime',async original=>({...await original<typeof import('./runtime')>(),NATIVE:true,
  savedSettings:vi.fn(),restoreSession:vi.fn().mockResolvedValue(undefined),saveSettings:vi.fn().mockResolvedValue(undefined),clearSession:vi.fn().mockResolvedValue(undefined),
  api:vi.fn().mockResolvedValue([]),native:vi.fn().mockResolvedValue({tasks:[]}),refreshReminders:vi.fn().mockResolvedValue(undefined),
}));
const record=(value:string|string[])=>({version:1,value});
const kinds=[studyPreferenceKind];
afterEach(()=>{cleanup();localStorage.clear();vi.clearAllMocks();});

describe('Android study-preference records',()=>{
  it('projects only the known fields and strict bounded Canvas ID shapes',()=>{
    expect(projectStudyPreference('term',{...record('all'),token:'PRIVATE',permission:true})).toEqual(record('all'));
    expect(projectStudyPreference('pinnedCourses',record(['8','2']))).toEqual(record(['8','2']));
    expect(projectStudyPreference('ignoredAssignments',record(['6:203']))).toEqual(record(['6:203']));
    for(const [id,value] of [
      ['token',record('123')],['theme',record('all')],['notificationPermission',record('current')],
      ['term',record('Bearer PRIVATE')],['term',record('all\n')],['term',{version:2,value:'all'}],
      ['hiddenCourses',record(['1:2'])],['hiddenAssignments',record(['1'])],['pinnedCourses',record(['2','2'])],
      ['ignoredAssignments',record(Array.from({length:257},(_,i)=>`1:${i}`))],['hiddenCourses',{version:1,value:[,]}],
      ['pinnedCourses',record(['1','https://example.test/credentials'])],['hiddenCourses',null],
    ])expect(projectStudyPreference(id,value)).toBeUndefined();
  });

  it('never stages legacy defaults, and persists only edited fields including explicit resets',async()=>{
    const scope='["fixture-edit","11"]',other='["fixture-edit","12"]';
    const before={...defaultStudy(),term:'987',pinnedCourses:['2','3'],hiddenAssignments:['2:100']};
    const seen:StudyPreferencesChange[]=[];
    const handler=(e:Event)=>seen.push((e as CustomEvent<StudyPreferencesChange>).detail);
    window.addEventListener(studyPreferencesChanged,handler);
    try{
      await saveStudyPreferenceEdits(scope,before,{...before});
      expect(await readStrictWorkspaceRows(scope,kinds)).toEqual([]);expect(seen).toEqual([]);
      const after={...before,pinnedCourses:[],term:'current'};
      await saveStudyPreferenceEdits(scope,before,after);
      expect((await readStrictWorkspaceRows(scope,kinds)).map(({id,value})=>[id,value])).toEqual([
        ['pinnedCourses',record([])],['term',record('current')],
      ]);
      expect(await readStudyPreferences(other)).toEqual([]);
      expect(seen).toEqual([{scope,source:'local'}]);
      const remote={...before,term:'all',hiddenCourses:['11']};
      expect(overlayStudyPreferences(remote,await readStudyPreferences(scope))).toEqual({...remote,term:'current',pinnedCourses:[]});
    }finally{window.removeEventListener(studyPreferencesChanged,handler);}
  });

  it('hydrates local fallback, applies first scoped download without echo, and cleans up on logout',async()=>{
    const account={...runtime.blankAccount(),accountId:'pref-hook-fixture',identityId:'21'};
    const scope=accountScope(account),other=accountScope({...account,identityId:'22'});
    const legacy={...defaultStudy(),term:'all',hiddenCourses:['60']};
    const uiKey=`canvas-ui-v2:${account.accountId}:${account.identityId}`;
    await writeWorkspaceSnapshot(uiKey,{version:1,assignments:[],downloads:[],seen:[],reminders:[],settings:DEFAULT_REMINDERS,study:legacy,syncedAt:0});
    vi.mocked(runtime.savedSettings).mockResolvedValue({currentId:account.accountId,accounts:[account]});
    const local=vi.fn();
    const listener=(e:Event)=>{if((e as CustomEvent<StudyPreferencesChange>).detail.source==='local')local(e);};
    window.addEventListener(studyPreferencesChanged,listener);
    try{
      const {result}=renderHook(()=>useLiveCanvas());
      await waitFor(()=>expect(result.current.starting).toBe(false));
      expect(result.current.state.study).toEqual(legacy);
      expect(await readStrictWorkspaceRows(scope,kinds)).toEqual([]);
      await act(async()=>{
        await commitStrictWorkspaceRows(scope,kinds,[],[
          {kind:studyPreferenceKind,id:'term',value:record('current')},
          {kind:studyPreferenceKind,id:'pinnedCourses',value:record(['55','56'])},
        ]);
        notifyStudyPreferences(other,'sync');
      });
      expect(result.current.state.study).toEqual(legacy);
      const downloaded=await readStrictWorkspaceRows(scope,kinds);
      await act(async()=>{notifyStudyPreferences(scope,'sync');});
      await waitFor(()=>expect(result.current.state.study).toEqual({...legacy,term:'current',pinnedCourses:['55','56']}));
      expect(await readStrictWorkspaceRows(scope,kinds)).toEqual(downloaded);
      expect(local).not.toHaveBeenCalled();
      let finish!: (rows:typeof downloaded)=>void;
      const slowRead=vi.spyOn(workspaceStore,'listWorkspaceRecords').mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
      try{
        act(()=>{
          notifyStudyPreferences(scope,'sync');
          result.current.editStudy(other,p=>({...p,term:'all'}));
          result.current.editStudy(scope,p=>({...p,pinnedCourses:[]}));
        });
        await waitFor(()=>expect(local).toHaveBeenCalledTimes(1));
        await act(async()=>{finish(downloaded);});
        await waitFor(()=>expect(slowRead).toHaveBeenCalledTimes(2));
        expect(result.current.state.study).toEqual({...legacy,term:'current',pinnedCourses:[]});
      }finally{slowRead.mockRestore();}
      expect((await readStudyPreferences(scope)).map(({id,value})=>[id,value])).toEqual([['pinnedCourses',record([])],['term',record('current')]]);
      await act(async()=>{await result.current.logout();});
      expect(await readStudyPreferences(scope)).toEqual([]);
    }finally{window.removeEventListener(studyPreferencesChanged,listener);}
  });
});
