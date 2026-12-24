import {beforeEach,describe,expect,it,vi} from 'vitest';

const native=vi.hoisted(()=>vi.fn(()=>Promise.resolve(true)));
vi.mock('./runtime',()=>({NATIVE:true,native}));

import {cancelFocusNotification,scheduleFocusNotification} from './focusNotifications';

describe('focus timer notifications',()=>{
  beforeEach(()=>native.mockClear());

  it('schedules the exact end time for the active account scope',()=>{
    const end=Date.now()+60_000;
    scheduleFocusNotification('abc123',end);
    expect(native).toHaveBeenCalledWith('scheduleFocusTimer',{scope:'abc123',endAt:Math.round(end)});
  });

  it('cancels only through the account scope and ignores invalid timers',()=>{
    cancelFocusNotification('abc123');
    scheduleFocusNotification('',Date.now()+10_000);
    scheduleFocusNotification('abc123',Date.now()-1);
    expect(native).toHaveBeenCalledTimes(1);
    expect(native).toHaveBeenCalledWith('cancelFocusTimer',{scope:'abc123'});
  });
});
