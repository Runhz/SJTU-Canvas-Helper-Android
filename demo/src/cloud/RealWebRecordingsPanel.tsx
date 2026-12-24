import { useRecordingZoom } from '../useRecordingZoom';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  LoaderCircle,
  QrCode,
  RefreshCw,
  Search,
  Subtitles,
  Video,
} from 'lucide-react';
import {
  cloudApi,
  type RecordingCourseItem,
  type RecordingLectureItem,
  type RecordingVideoDetail,
} from './cloudApi';
import { getActiveCustomModel, switchWorkspace, useCloudStore } from './cloudStore';
import { getChatModelConfig } from '../chatModelRouting';
import { RecordingStudyWorkspace, type OpenRecordingAssistant } from '../RecordingStudyWorkspace';
import type { Course } from '../domain';

export function RealWebRecordingsPanel({
  handset = false,
  onOpenLogin,
  onAsk,
  notify,
  scope = 'web', pane,
  canvasCourses = [],
  target,
}: {
  handset?: boolean;
  onOpenLogin: () => void;
  onAsk: OpenRecordingAssistant;
  notify: (msg: string) => void;
  scope?: string;
  pane?: 'left' | 'right';
  canvasCourses?: readonly Course[];
  target?: { id: string; recording: { id: string; title: string; courseId: string }; positionMs: number };
}) {
  const cloud = useCloudStore();
  const hasVideoAuth = Boolean(
    cloud.authStatus?.services?.jaccount ||
      cloud.authStatus?.services?.video_space ||
      cloud.authStatus?.services?.legacy_video,
  );

  const [courses, setCourses] = useState<RecordingCourseItem[]>([]);
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [coursesError, setCoursesError] = useState('');
  const [courseFilter, setCourseFilter] = useState('');

  const [selectedCourse, setSelectedCourse] = useState<RecordingCourseItem | null>(null);
  const [lectures, setLectures] = useState<RecordingLectureItem[]>([]);
  const [lecturesLoading, setLecturesLoading] = useState(false);

  const [selectedLecture, setSelectedLecture] = useState<RecordingLectureItem | null>(null);
  const [detail, setDetail] = useState<RecordingVideoDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [initialTime, setInitialTime] = useState(0);
  const courseRequest = useRef(0);
  const lectureRequest = useRef(0);
  const lastTarget = useRef('');
  const zoom = useRecordingZoom();
  const [pending, setPending] = useState<HTMLElement | null>(null);

  // Cross-course subtitle search
  const [globalCourseQ, setGlobalCourseQ] = useState('');
  const [globalKwQ, setGlobalKwQ] = useState('');
  const [searchingGlobal, setSearchingGlobal] = useState(false);
  const [globalHits, setGlobalHits] = useState<
    Array<{
      courseName: string;
      videoId: string;
      lectureTitle: string;
      date: string;
      timeLabel: string;
      timeSec: number;
      text: string;
    }>
  >([]);

  const loadCourses = async () => {
    setCoursesLoading(true);
    setCoursesError('');
    try {
      const res = await cloudApi.listRecordingCourses();
      setCourses(res.courses || []);
    } catch (err) {
      setCoursesError(err instanceof Error ? err.message : String(err));
    } finally {
      setCoursesLoading(false);
    }
  };

  useEffect(() => {
    setSelectedCourse(null);
    setSelectedLecture(null);
    setDetail(null);
    setCourses([]);
    courseRequest.current++;
    lectureRequest.current++;
    lastTarget.current = '';
    setPending(null);
    if (hasVideoAuth) void loadCourses();
  }, [hasVideoAuth, scope]);

  const openCourse = async (course: RecordingCourseItem, card?: HTMLElement) => {
    if (card && pending === card) return;
    const request = ++courseRequest.current;
    lectureRequest.current++;
    setPending(card || null);
    setLecturesLoading(!card);
    try {
      const res = await cloudApi.listRecordingVideos(course.teclId, course.canvasCourseId || '');
      if (request !== courseRequest.current) return;
      if (!card) setLectures(res.lectures || []);
      else if (card.isConnected) zoom.move(1, card, () => {
        setSelectedCourse(course);
        setSelectedLecture(null);
        setDetail(null);
        setLectures(res.lectures || []);
      });
    } catch (err) {
      if (request === courseRequest.current) notify(err instanceof Error ? err.message : '获取课程录播清单失败');
    } finally {
      if (request === courseRequest.current) {
        setLecturesLoading(false);
        setPending(null);
      }
    }
  };

  const openLecture = async (lecture: RecordingLectureItem, seconds = 0, card?: HTMLElement) => {
    if (card && pending === card) return;
    const request = ++lectureRequest.current;
    courseRequest.current++;
    setLecturesLoading(false);
    setPending(card || null);
    const select = (data: RecordingVideoDetail | null) => {
      setSelectedLecture(lecture);
      setInitialTime(seconds);
      setDetail(data);
      setDetailError('');
      setDetailLoading(!data);
    };
    if (!card) select(null);
    try {
      const res = await cloudApi.getRecordingDetail(lecture.id);
      if (request !== lectureRequest.current) return;
      if (!card) setDetail(res);
      else if (card.isConnected) zoom.move(2, card, () => select(res));
    } catch (err) {
      if (request === lectureRequest.current) {
        const message = err instanceof Error ? err.message : '加载录播与字幕详情失败';
        if (card) notify(message);
        else setDetailError(message);
      }
    } finally {
      if (request === lectureRequest.current) {
        setDetailLoading(false);
        setPending(null);
      }
    }
  };

  useEffect(() => {
    if (!target || !hasVideoAuth || lastTarget.current === target.id) return;
    lastTarget.current = target.id;
    const recording = target.recording;
    void openLecture({
      ...recording, courseName: canvasCourses.find(course => course.id === recording.courseId)?.name || '',
      week: '', date: '', classroom: '', teacher: '', available: true, source: 'video_space',
    }, target.positionMs / 1000);
  }, [target, hasVideoAuth, scope]);

  const handleGlobalSearch = async () => {
    if (!globalCourseQ.trim() && !globalKwQ.trim()) {
      notify('请输入课程名或字幕关键词后再检索');
      return;
    }
    setSearchingGlobal(true);
    try {
      const res = await cloudApi.searchRecordingSubtitles({
        course_query: globalCourseQ.trim(),
        keyword: globalKwQ.trim(),
        max_lectures: 8,
      });
      setGlobalHits(res.matches || []);
      notify(`已扫描 ${res.lecturesScanned} 讲录像，命中 ${res.matches?.length || 0} 条真实字幕`);
    } catch (err) {
      notify(err instanceof Error ? err.message : '全课字幕检索失败');
    } finally {
      setSearchingGlobal(false);
    }
  };

  const filteredCourses = useMemo(() => {
    const q = courseFilter.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter(c => `${c.name} ${c.code} ${c.teacher}`.toLowerCase().includes(q));
  }, [courses, courseFilter]);


  if (!hasVideoAuth) {
    return (
      <div className="yansi-real-rec-gate">
        <div className="yansi-real-rec-gate-card">
          <div className="yansi-real-rec-gate-icon">
            <Video size={26} />
          </div>
          <h2>扫码登录 jAccount 解锁交大真实录播与字幕</h2>
          <p>
            交大课堂录播（<code>v.sjtu.edu.cn</code>）、AI 语音转写字幕及 PPT 切片识别必须通过 jAccount 统一认证访问（仅 Canvas Token 无法替代）。扫码一次即可在 Web 端直连观看真实多机位录像，并让涵鹿/砚思直接检索任意课程字幕。
          </p>
          <div className="button-row" style={{ justifyContent: 'center', marginTop: 14 }}>
            <button type="button" className="button primary" onClick={onOpenLogin}>
              <QrCode size={15} />
              <span>立即扫码登录 jAccount</span>
            </button>
            <button type="button" className="button secondary" onClick={() => switchWorkspace('demo')}>
              <span>先逛示例课堂录播</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const renderPage = () => {
  // Player view for a specific real lecture
  if (selectedLecture) {
    const matchingCourse = selectedCourse?.canvasCourseId ||
      canvasCourses.find(course => course.name === selectedLecture.courseName)?.id || target?.recording.courseId || '';
    return (
      <div ref={zoom.page} key="player" className="yansi-real-rec-player">
        <div className="yansi-real-rec-topbar">
          <button type="button" className="text-button" onClick={() => zoom.move(2, null, () => {
            lectureRequest.current++;
            setSelectedLecture(null);
            setDetail(null);
          })}><ArrowLeft size={15}/>{selectedCourse ? '返回讲次列表' : '返回全部录播课程'}</button>
          <div className="yansi-real-rec-title">
            <strong data-zoom-title>{selectedLecture.title}</strong>
            <span>{[selectedLecture.date, selectedLecture.classroom, selectedLecture.teacher].filter(Boolean).join(' · ')}</span>
          </div>
        </div>
        {detailLoading && <div className="empty" role="status"><LoaderCircle size={24} className="spin"/>正在加载视频、字幕与 PPT…</div>}
        {detailError && <div role="alert" className="notice amber">{detailError}
          <button className="text-button" onClick={() => void openLecture(selectedLecture, initialTime)}>重试</button>
        </div>}
        {detail && <RecordingStudyWorkspace pane={pane} key={detail.videoId} detail={detail} scope={scope} title={selectedLecture.title}
          courseId={matchingCourse} courseName={selectedLecture.courseName} courses={canvasCourses} initialTime={initialTime}
          onAsk={onAsk} notify={notify}
          loadOutline={() => cloudApi.getRecordingOutline(selectedLecture.id, { model: getActiveCustomModel() || undefined }, getChatModelConfig(undefined) || undefined)}/>}
      </div>
    );
  }

  // Course lectures list
  if (selectedCourse) {
    return (
      <div ref={zoom.page} key="lectures" className="yansi-real-rec-lectures">
        <div className="yansi-real-rec-topbar">
          <button type="button" className="text-button" onClick={() => zoom.move(1, null, () => {
            courseRequest.current++;
            lectureRequest.current++;
            setPending(null);
            setSelectedCourse(null);
          })}>
            <ArrowLeft size={15} />
            <span>返回全部录播课程</span>
          </button>
          <div className="yansi-real-rec-title">
            <strong data-zoom-title>{selectedCourse.name}</strong>
            <span>{[selectedCourse.code, selectedCourse.teacher, selectedCourse.term].filter(Boolean).join(' · ')}</span>
          </div>
          <button type="button" className="text-button" onClick={() => void openCourse(selectedCourse)}>
            <RefreshCw size={14} />
            <span>刷新讲次</span>
          </button>
        </div>

        {lecturesLoading ? (
          <div className="empty">
            <LoaderCircle size={24} className="spin" />
            <h3>正在读取交大录播讲次…</h3>
          </div>
        ) : lectures.length === 0 ? (
          <div className="empty">
            <Video size={26} />
            <h3>该课程暂无已发布的录播讲次</h3>
            <p>部分课程仅线下授课或录播尚未转码就绪。</p>
          </div>
        ) : (
          <div className="yansi-real-lecture-list">
            {lectures.map((lec, index) => (
              <button
                type="button"
                key={lec.id}
                className="yansi-real-lecture-card"
                style={{animationDelay: Math.min(index, 6) * 28 + 'ms'}}
                data-zoom-key={lec.id} aria-busy={pending?.dataset.zoomKey === String(lec.id)} onClick={e => void openLecture(lec, 0, e.currentTarget)}
              >
                <span className="lecture-seq" aria-hidden="true">{String(index+1).padStart(2,'0')}</span>
                <div>
                  <strong data-zoom-title>{lec.title}</strong>
                  <span>{[lec.date, lec.classroom, lec.teacher].filter(Boolean).join(' · ') || '交大课堂录像'}</span>
                </div>
                {pending?.dataset.zoomKey === String(lec.id) ? <span className="recording-pending" role="status"><LoaderCircle className="spin" size={14}/>加载视频中…</span> : <span className={`pill ${lec.available ? 'green' : 'gray'}`}>
                  {lec.available ? '可播放 · 看字幕' : '处理中'}
                </span>}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Main real courses + cross-course subtitle search view
  return (
    <div ref={zoom.page} key="home" className="yansi-real-rec-home">
      <div className="yansi-real-rec-header">
        <div>
          <h2>{handset?'课堂录播与字幕':'真实交大课堂录播与字幕（v.sjtu.edu.cn）'}</h2>
          <p>
            已登录：{cloud.authStatus?.user?.name || cloud.authStatus?.user?.account || '交大同学'} ·{' '}
            {courses.length} 门录播关联课程
          </p>
        </div>
        <div className="yansi-cloud-inline-actions">
          <button type="button" className="text-button" disabled={coursesLoading} onClick={() => void loadCourses()}>
            <RefreshCw size={14} className={coursesLoading ? 'spin' : ''} />
            <span>刷新课程</span>
          </button>
          <a
            className="text-button"
            href="https://v.sjtu.edu.cn/jy-application-resourcemanage-ui/"
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={14} />
            <span>打开原站</span>
          </a>
        </div>
      </div>

      {/* Cross-course real subtitle search */}
      <div className="yansi-subtitle-finder">
        {handset&&<p className="phone-finder-hint">不填关键词可汇总该课程各讲字幕</p>}
        <div className="yansi-subtitle-finder-inputs">
          <input
            aria-label="课程名筛选"
            placeholder={handset?"输入课程名":"课程名（如：数字图像处理基础）"}
            value={globalCourseQ}
            onChange={e => setGlobalCourseQ(e.target.value)}
          />
          <input
            aria-label="字幕关键词"
            placeholder={handset?"字幕关键词（选填）":"可选字幕关键词（留空则汇总本课各讲字幕）"}
            value={globalKwQ}
            onChange={e => setGlobalKwQ(e.target.value)}
          />
          <button
            type="button"
            className="yansi-cloud-btn primary"
            disabled={searchingGlobal}
            onClick={() => void handleGlobalSearch()}
          >
            {searchingGlobal ? <LoaderCircle size={14} className="spin" /> : <Subtitles size={14} />}
            <span>检索真实字幕</span>
          </button>
        </div>

        {globalHits.length > 0 && (
          <div className="yansi-subtitle-hits">
            {globalHits.slice(0, 12).map((hit, i) => (
              <div key={`${hit.videoId}-${i}`} className="yansi-subtitle-hit-row">
                <div>
                  <span className="yansi-hit-badge">{hit.courseName} · {hit.timeLabel}</span>
                  <small>{hit.lectureTitle}</small>
                  <p>{hit.text}</p>
                </div>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    void openLecture({
                      id: hit.videoId,
                      courseName: hit.courseName,
                      title: hit.lectureTitle,
                      week: '',
                      date: hit.date,
                      classroom: '',
                      teacher: '',
                      available: true,
                      source: 'video_space',
                    });
                  }}
                >
                  <FileText size={13} />
                  <span>查看本讲</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <label className="search-field compact-search" style={{ marginBlock: '10px 14px' }}>
        <Search size={15} />
        <input
          placeholder={handset?"按课程名、教师或课号筛选":"筛选我的录播课程名称、教师或课号…"}
          value={courseFilter}
          onChange={e => setCourseFilter(e.target.value)}
        />
      </label>

      {coursesError && <div className="yansi-cloud-error">{coursesError}</div>}

      {coursesLoading ? (
        <div className="empty">
          <LoaderCircle size={24} className="spin" />
          <h3>正在获取交大录播课程列表…</h3>
        </div>
      ) : filteredCourses.length === 0 ? (
        <div className="empty">
          <Video size={26} />
          <h3>暂无匹配的录播课程</h3>
          <p>请点击右上角刷新课程，或确认已选课程在交大录播平台已开通。</p>
        </div>
      ) : (
        <div className="recording-course-grid">
          {filteredCourses.map(c => (
            <button
              type="button"
              key={c.teclId}
              className="recording-course-card blue"
              data-zoom-key={c.teclId} aria-busy={pending?.dataset.zoomKey === String(c.teclId)} onClick={e => void openCourse(c, e.currentTarget)}
            >
              <span className="recording-card-code">{c.code || c.term || '真实录播'}</span>
              <strong data-zoom-title>{c.name}</strong>
              {pending?.dataset.zoomKey === String(c.teclId) ? <span className="recording-pending" role="status"><LoaderCircle className="spin" size={14}/>读取讲次中…</span> : <span>{c.teacher ? `${c.teacher} · ` : ''}进入看字幕与录像 <ChevronRight size={13} /></span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  };
  return renderPage();
}
