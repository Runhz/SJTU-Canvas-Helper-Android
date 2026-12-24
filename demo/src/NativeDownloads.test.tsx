import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
vi.mock('./runtime',()=>({NATIVE:true,api:vi.fn(),native:vi.fn()}));
import * as runtime from './runtime';
import {NativeDownloadList} from './NativePanels';

const task={id:'17',courseId:'7',name:'讲义.pptx',resourceId:'42',path:'public:Download/Canvas随行/讲义.pptx',progress:100,status:'completed' as const};

beforeEach(()=>{vi.clearAllMocks();vi.mocked(runtime.native).mockResolvedValue({});vi.mocked(runtime.api).mockResolvedValue({url:'https://oc.sjtu.edu.cn/preview'});});
afterEach(cleanup);

describe('local downloads open directly without web preview',()=>{
  it('opens a downloaded file directly when tapping the completed card without a standalone open button',async()=>{
    render(<NativeDownloadList tasks={[task]} scope='["student","42"]' notify={()=>{}}/>);
    expect(screen.getByText('已保存至本地 Download/Canvas随行')).toBeTruthy();
    expect(screen.queryByRole('button',{name:'打开'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'打开 讲义.pptx'}));
    await waitFor(()=>expect(runtime.native).toHaveBeenCalledWith('openFile',expect.objectContaining({id:'17',path:task.path})));
    expect(runtime.api).not.toHaveBeenCalled();
    expect(runtime.native).not.toHaveBeenCalledWith('openDocumentPreview',expect.anything());
  });
  it('opens videos directly and lets the user share, save-as, and delete downloads',async()=>{
    render(<NativeDownloadList tasks={[{...task,name:'课堂.mp4',path:'/storage/old.mp4',resourceId:'canvas:201:0'},{...task,id:'18',name:'未完成.pdf',status:'failed'}]} scope='["student","42"]' notify={()=>{}}/>);
    expect(screen.getByText('已保存至本机（可另存为到公共下载）')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'另存为 课堂.mp4'}));
    expect(runtime.native).toHaveBeenCalledWith('exportFile',expect.objectContaining({id:'17'}));
    fireEvent.click(screen.getByRole('button',{name:'删除下载 课堂.mp4'}));
    fireEvent.click(screen.getByRole('button',{name:'确认删除'}));
    await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button',{name:'删除下载 未完成.pdf'}));
    fireEvent.click(screen.getByRole('button',{name:'确认删除'}));
    expect(runtime.native).toHaveBeenCalledWith('deleteDownload',expect.objectContaining({id:'17'}));
    expect(runtime.native).toHaveBeenCalledWith('deleteDownload',expect.objectContaining({id:'18'}));
  });
});
