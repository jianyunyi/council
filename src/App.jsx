import { useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  Activity, Bot, Check, ChevronDown, CircleHelp, FileCode2, FolderGit2, GitBranch,
  GitPullRequest, MessageSquare, Plus, Send, Settings2, ShieldCheck, Sparkles,
  SquareTerminal, X,
} from 'lucide-react';

const stages = ['提案', '质询', '独立评审', '方案合并'];
const colors = ['cyan', 'green', 'amber', 'blue'];
const emptyRole = { Name: '', Model: '', Duty: '', Skill: '', Scope: '工作区', Read: true, Write: false, Run: false, Commit: false, Share: false };
const minutes = (value) => value ? new Date(value).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';

function App() {
  const [snapshot, setSnapshot] = useState(null);
  const [view, setView] = useState('议事空间');
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [stream, setStream] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');
  const [text, setText] = useState('');
  const [modal, setModal] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [workspacePath, setWorkspacePath] = useState('');
  const [isImport, setIsImport] = useState(false);
  const [gateway, setGateway] = useState({ Base: '', Key: '' });
  const [roleDraft, setRoleDraft] = useState(emptyRole);
  const [roleIndex, setRoleIndex] = useState(-1);
  const [taskRole, setTaskRole] = useState(0);
  const [taskTitle, setTaskTitle] = useState('');
  const [selectedTask, setSelectedTask] = useState('');
  const [filter, setFilter] = useState('所有角色');
  const [filterOpen, setFilterOpen] = useState(false);

  const workspace = snapshot?.Spaces?.[snapshot?.Current] ?? null;
  const roles = workspace?.Roles ?? [];
  const tasks = (workspace?.Tasks ?? []).filter((task) => task.Issue === workspace?.Issue);
  const messages = workspace?.Messages ?? [];
  const events = workspace?.Events ?? [];
  const visibleMessages = filter === '所有角色' ? messages : messages.filter((message) => message.Who === filter);
  const currentTask = tasks.find((task) => task.ID === selectedTask) ?? tasks.at(-1) ?? null;
  const budget = workspace?.MaxTokens ? Math.min(100, Math.round((workspace.Tokens / workspace.MaxTokens) * 100)) : 0;
  const currentStage = Math.min(workspace?.Step ?? 0, 4);
  const stageActor = (index) => roles[index]?.Name ?? `席位 ${index + 1}`;

  useEffect(() => {
    let alive = true;
    let stopListening;
    (async () => {
      try {
        stopListening = await listen('engine-delta', (event) => {
          if (alive) setStream((current) => current + (event.payload?.text ?? ''));
        });
        const response = await invoke('engine_request', { request: { Op: 'state' } });
        if (!alive) return;
        setSnapshot(response.State);
        if (response.Error) setError(response.Error);
      } catch (cause) {
        if (alive) setError(`桌面引擎连接失败。请从 Council 桌面入口启动。${cause?.message ? ` ${cause.message}` : ''}`);
      }
    })();
    return () => { alive = false; stopListening?.(); };
  }, []);

  const call = async (Op, fields = {}, label = Op) => {
    if (busy) return null;
    setBusy(true);
    setBusyLabel(label);
    setError('');
    setPreview('');
    setStream('');
    try {
      const response = await invoke('engine_request', { request: { Op, ...fields } });
      if (response.State) setSnapshot(response.State);
      if (response.Preview) setPreview(response.Preview);
      if (response.Error) setError(response.Error);
      return response;
    } catch (cause) {
      setError(cause?.message || String(cause));
      return null;
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  const submitMessage = async () => {
    const value = text.trim();
    if (!value || !workspace) return;
    const mention = roles.find((role) => value.includes(`@${role.Name}`));
    setText('');
    if (!workspace.Topic) {
      await call('start', { Text: value }, '建立议题');
    } else if (mention) {
      const index = roles.indexOf(mention);
      await call('mention', { Text: value, Role: index }, `呼叫 ${mention.Name}`);
    } else {
      await call('chat', { Text: value }, '追加意见');
    }
  };

  const createWorkspace = async (event) => {
    event.preventDefault();
    if (!workspaceName.trim() || !workspacePath.trim()) return;
    const response = await call(isImport ? 'import' : 'create', { Text: workspaceName.trim(), Path: workspacePath.trim() }, isImport ? '导入工作区' : '创建工作区');
    if (response && !response.Error) {
      setWorkspaceName('');
      setWorkspacePath('');
      setModal('');
    }
  };

  const saveRole = async (event) => {
    event.preventDefault();
    const response = await call('roles', { Role: roleIndex, Member: roleDraft }, '保存角色');
    if (response && !response.Error) setModal('');
  };

  const saveGateway = async (event) => {
    event.preventDefault();
    const response = await call('gateway', gateway, '保存模型网关');
    if (response && !response.Error) setModal('');
  };

  const createTask = async (event) => {
    event.preventDefault();
    if (!taskTitle.trim()) return;
    const response = await call('task', { Role: taskRole, Text: taskTitle.trim() }, '创建隔离工作树');
    if (response && !response.Error) {
      setTaskTitle('');
      setSelectedTask(response.State?.Spaces?.[response.State?.Current]?.Tasks?.at(-1)?.ID ?? '');
      setModal('');
      setView('代码任务');
    }
  };

  const openRole = (index) => {
    setRoleIndex(index);
    setRoleDraft(index < 0 ? { ...emptyRole, Model: snapshot?.Models?.[0] ?? 'deepseek-chat' } : { ...roles[index] });
    setModal('role');
  };

  if (!snapshot) {
    return <div className="startup"><div className="brand-mark">C<span>·</span></div><h1>Council</h1><p>{error || '正在连接本地 Go 引擎…'}</p></div>;
  }

  return <div className="app-shell">
    <aside className="rail">
      <div className="brand-mark">C<span>·</span></div>
      <button className="rail-button active" title="工作台" onClick={() => setView('议事空间')}><FolderGit2 size={18}/></button>
      <button className="rail-button" title="代码任务" onClick={() => setView('代码任务')}><GitBranch size={18}/></button>
      <button className="rail-button" title="审计时间线" onClick={() => setView('审计时间线')}><Activity size={18}/></button>
      <div className="rail-spacer"/>
      <button className="rail-button" title="设置模型网关" onClick={() => { setGateway({ Base: snapshot.Base || '', Key: '' }); setModal('gateway'); }}><Settings2 size={18}/></button>
      <div className="avatar">我</div>
    </aside>

    <aside className="sidebar">
      <div className="workspace-picker">
        <div className="workspace-icon"><FolderGit2 size={17}/></div>
        <div className="workspace-title"><strong>{workspace?.Name ?? '未选择工作区'}</strong><span>{workspace ? workspace.Path : '本地工作区'}</span></div>
        <button className="picker-action" title="创建或导入工作区" onClick={() => setModal('workspace')}><Plus size={15}/></button>
      </div>
      {snapshot.Spaces?.length > 1 && <select className="workspace-select" value={workspace?.Path ?? ''} onChange={(event) => call('switch', { Path: event.target.value }, '切换工作区')}>
        {snapshot.Spaces.map((space) => <option key={space.Path} value={space.Path}>{space.Name}</option>)}
      </select>}
      <div className="sidebar-label">工作区</div>
      {['议事空间', '代码任务', '审计时间线'].map((item, index) => {
        const Icon = [MessageSquare, GitBranch, Activity][index];
        return <button key={item} className={`side-link ${view === item ? 'selected' : ''}`} onClick={() => setView(item)}><Icon size={16}/>{item}{item === '代码任务' && <span className="count">{tasks.length}</span>}</button>;
      })}
      <div className="sidebar-label role-label">AI 角色 <button title="添加 AI 角色" onClick={() => openRole(-1)}><Plus size={15}/></button></div>
      {roles.map((role, index) => <button key={`${role.Name}-${index}`} onClick={() => openRole(index)} className="person-row">
        <span className={`person-dot ${colors[index % colors.length]}`}><Bot size={13}/></span>
        <span className="person-copy"><strong>{role.Name}</strong><small>{role.Model}</small></span>
        <span className={`online-dot ${role.Read ? '' : 'off'}`}/>
      </button>)}
      <div className="sidebar-bottom">
        <div className="local-status"><span className="status-led"/><span><strong>本地模式</strong><small>数据保存在此设备</small></span></div>
        <button className="help-link" onClick={() => setError('快捷键：Ctrl + Enter 发送消息。角色权限和工作区设置在侧边栏配置。')}><CircleHelp size={15}/>快捷键与帮助</button>
      </div>
    </aside>

    <main className="main-panel">
      <header className="topbar">
        <div className="breadcrumb"><span>工作区</span><span className="slash">/</span><strong>{view}</strong>{workspace?.Topic && <span className="issue-pill">{workspace.Issue}</span>}</div>
        <div className="top-actions"><div className="connection"><span className="status-led"/>{snapshot.Base ? '模型网关已配置' : '离线演练'}</div><button className="icon-button" title="模型网关" onClick={() => { setGateway({ Base: snapshot.Base || '', Key: '' }); setModal('gateway'); }}><Settings2 size={17}/></button><button className="user-chip">我</button></div>
      </header>
      <div className="content">
        {!workspace ? <section className="empty-workspace">
          <div className="empty-icon"><FolderGit2 size={23}/></div><div className="eyebrow">LOCAL FIRST WORKSPACE</div><h1>创建你的共享工作区</h1><p>选择一个本地文件夹。议事记录保存在本机，代码任务会使用独立 Git worktree。</p>
          <button className="approve-button" onClick={() => { setIsImport(false); setModal('workspace'); }}><Plus size={15}/>创建工作区</button>
          <button className="outline-button" onClick={() => { setIsImport(true); setModal('workspace'); }}><FolderGit2 size={15}/>导入 Git 仓库</button>
        </section> : view === '议事空间' ? <>
          <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/>COUNCIL SESSION <span className="session-id">· {workspace.Issue || '尚未开始'}</span></div><h1>{workspace.Topic || '建立新的议题'}</h1><p>提案、质询、独立评审和方案合并由你控制推进。</p></div>
            {!workspace.Topic && <button className="more-button" title="创建议题" onClick={() => document.querySelector('.message-input')?.focus()}><Plus size={18}/></button>}
          </div>
          <section className="protocol-card"><div className="protocol-head"><div className="protocol-title"><span className="protocol-icon"><ShieldCheck size={16}/></span><strong>议事协议</strong><span className="protocol-sub">四阶段流程</span></div>
            <div className="budget"><span>Token</span><div className="budget-track"><i style={{ width: `${budget}%` }}/></div><strong>{workspace.Tokens ?? 0} / {workspace.MaxTokens ?? 0}</strong><span className="budget-sep"/><span>第 {workspace.Round || 0} / {workspace.MaxRounds || 0} 轮</span></div>
          </div><div className="steps">{stages.map((item, index) => <div key={item} className={`step ${index < currentStage ? 'done' : ''} ${index === currentStage ? 'current' : ''}`}><span className="step-node">{index < currentStage ? <Check size={13}/> : String(index + 1).padStart(2, '0')}</span><span>{item}</span>{index < stages.length - 1 && <i className="step-line"/>}</div>)}</div>
          <div className="protocol-foot"><span><span className="pulse-dot"/>{workspace.Approved ? '方案已裁决' : currentStage >= 4 ? '等待用户裁决' : workspace.Topic ? '议事进行中' : '等待议题'}</span><span className="foot-sep">·</span><span>失败席位可重试一次</span><button onClick={() => call('settings', { MaxRounds: workspace.MaxRounds || 3, MaxCalls: workspace.MaxCalls || 12, MaxTokens: workspace.MaxTokens || 10000, Text: workspace.Exclude || '' }, '读取预算设置')}>预算 {workspace.Calls || 0} / {workspace.MaxCalls || 0} 次</button></div></section>

          <div className="section-heading"><div><h2>讨论记录</h2><span className="message-count">{visibleMessages.length} 条消息</span></div><div className="filter-wrap"><button className="filter-button" onClick={() => setFilterOpen(!filterOpen)}><span className="filter-dot"/>{filter}<ChevronDown size={14}/></button>{filterOpen && <div className="filter-menu">{['所有角色', ...new Set(messages.map((message) => message.Who))].map((name) => <button key={name} onClick={() => { setFilter(name); setFilterOpen(false); }}>{name}</button>)}</div>}<button className="quiet-button" title="讨论记录只追加" disabled><span>只追加</span><span className="lock">⌑</span></button></div></div>

          <div className="timeline">{visibleMessages.map((message, index) => {
            const roleIndex = roles.findIndex((role) => role.Name === message.Who);
            const tone = roleIndex < 0 ? 'neutral' : colors[roleIndex % colors.length];
            return <article className={`message ${message.Who === '我' ? 'user-message' : ''}`} key={`${message.Issue}-${message.At}-${index}`}>
              <div className={`message-avatar ${tone}`}>{message.Who === '我' ? '我' : <Bot size={17}/>}</div><div className="message-body"><div className="message-meta"><strong>{message.Who}</strong>{message.Model && <span className="model-label">{message.Model}</span>}<span className={`stage-tag ${tone}`}>{message.Stage}</span>{message.Failed && <span className="error-tag">失败</span>}<time>{minutes(message.At)}</time></div><p>{message.Text}</p>
                {message.Failed && <button className="inline-action" onClick={() => call('again', { Role: roleIndex }, `重试 ${message.Who}`)}>重试席位</button>}
              </div>
            </article>;
          })}
            {busy && <article className="message streaming-message"><div className="message-avatar cyan"><Bot size={17}/></div><div className="message-body"><div className="message-meta"><strong>{busyLabel}</strong><span className="stage-tag">处理中</span></div><p>{stream || '正在连接模型并等待首个内容片段…'}<span className="cursor-blink">▍</span></p></div></article>}
          </div>
          <div className="composer"><div className="composer-tools"><span>{workspace.Topic ? '发送至议事空间' : '提出议题'}</span><button onClick={() => setText((value) => `${value}${value ? ' ' : ''}@${roles[0]?.Name ?? 'AI'} `)}><span className="at-symbol">@</span> 提及角色</button><span className="compose-hint">普通消息会追加意见，@角色 会调用对应模型</span></div><div className="input-row"><textarea className="message-input" value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) submitMessage(); }} placeholder={workspace.Topic ? '补充背景、提出问题，或输入 @角色…' : '写下要讨论的议题…'} rows="2"/><button className="send-button" onClick={submitMessage} disabled={busy || !text.trim()}><Send size={15}/>{workspace.Topic ? '发送' : '开始'}<span>Ctrl ↵</span></button></div></div>
          <div className="decision-bar"><div className="decision-copy"><span className="decision-icon"><ShieldCheck size={16}/></span><div><strong>{workspace.Approved ? '方案已裁决通过' : currentStage >= 4 ? '等待用户裁决' : '议事尚未结束'}</strong><small>{workspace.Approved ? '可创建独立工作树并分派代码任务' : '议事结束后由你决定是否进入代码执行'}</small></div></div><div className="decision-actions"><button className="outline-button" disabled={busy || !workspace.Topic || currentStage >= 4} onClick={() => call('step', { Role: -1 }, `议事阶段：${stages[currentStage]}`)}><SquareTerminal size={15}/>下一阶段</button><button className="approve-button" disabled={busy || currentStage < 4 || workspace.Approved} onClick={() => call('approve', {}, '裁决方案')}><Check size={15}/>裁决并批准</button></div></div>
        </> : view === '代码任务' ? <section className="task-page">
          <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/>ISOLATED WORKTREES</div><h1>代码任务</h1><p>每个 AI 任务在独立 worktree 中写入，审查差异后才能提交。</p></div><button className="approve-button" disabled={busy || !workspace.Approved} onClick={() => { setTaskRole(roles.findIndex((role) => role.Write)); setModal('task'); }}><Plus size={15}/>新建任务</button></div>
          {!workspace.Topic && <div className="notice-card">先提出议题、完成四阶段议事并裁决方案，才能创建代码任务。</div>}
          {workspace.Topic && !workspace.Approved && <div className="notice-card">方案尚未裁决。AI 还不能创建或修改代码。</div>}
          {!tasks.length ? <div className="empty-task large-empty"><div className="empty-icon"><GitBranch size={20}/></div><strong>当前议题还没有代码任务</strong><p>裁决通过后，可以为拥有写入权限的 AI 创建隔离工作树。</p></div> : <div className="task-list">{tasks.map((task) => <TaskCard key={task.ID} task={task} selected={currentTask?.ID === task.ID} busy={busy} onSelect={() => setSelectedTask(task.ID)} onAction={(op) => call(op, { ID: task.ID }, `${task.Name} · ${op}`)}/>)}</div>}
          {currentTask?.Diff && <section className="diff-panel"><div className="diff-title"><FileCode2 size={15}/><strong>{currentTask.Title}</strong><code>{currentTask.Branch}</code><span>{currentTask.Commit ? `提交 ${currentTask.Commit.slice(0, 10)}` : '待提交'}</span></div><pre>{currentTask.Diff}</pre></section>}
        </section> : <section className="audit-page"><div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/>LOCAL AUDIT TRAIL</div><h1>审计时间线</h1><p>议事、授权与工作树操作保存在本地数据库并导出为 JSONL。</p></div><ShieldCheck size={20}/></div>
          {events.length ? <div className="audit-list full-audit">{[...events].reverse().map((event) => <div className="audit-entry" key={`${event.Hash}`}><i className="audit-node cyan-node"/><div><strong>{event.Action}</strong><small>{event.Detail || workspace.Name} · {event.Issue}</small><time>{minutes(event.At)}</time><code>{event.Hash?.slice(0, 16)}</code></div></div>)}</div> : <div className="notice-card">当前工作区还没有审计事件。</div>}
          <div className="chain-note"><ShieldCheck size={15}/>事件按前序哈希串联。文件执行留有独立工作树、提交与差异来源。</div>
        </section>}
        {busy && <div className="operation-strip"><span className="typing-dots"><b/><b/><b/></span><strong>{busyLabel}</strong><span>{stream ? '正在接收可见输出' : '等待本地引擎响应'}</span></div>}
        {error && <div className="error-banner" role="alert"><strong>操作未完成</strong><span>{error}</span><button onClick={() => setError('')}><X size={14}/></button></div>}
        {!!preview && <div className="preview-panel"><div><strong>文件预览</strong><button onClick={() => setPreview('')}><X size={14}/></button></div><pre>{preview}</pre></div>}
      </div>
    </main>

    <aside className="inspector">
      <div className="inspector-head"><h2>执行审计</h2><button className="more-button small" title="查看完整审计" onClick={() => setView('审计时间线')}>•••</button></div>
      <div className="audit-banner"><span className="audit-shield"><ShieldCheck size={16}/></span><div><strong>授权边界已启用</strong><small>工作树与角色权限由本地引擎检查</small></div><Check size={15} className="audit-check"/></div>
      <div className="inspector-section"><div className="inspector-section-title"><span>任务工作树</span><span className="task-count">{tasks.length}</span><button disabled={!workspace?.Approved} onClick={() => setModal('task')}><Plus size={15}/></button></div>
        {tasks.length ? tasks.slice().reverse().map((task) => <button className={`mini-task ${selectedTask === task.ID ? 'selected' : ''}`} key={task.ID} onClick={() => { setSelectedTask(task.ID); setView('代码任务'); }}><GitBranch size={14}/><span><strong>{task.Title}</strong><small>{task.Name} · {task.Status}</small></span></button>) : <div className="empty-task"><div className="empty-icon"><GitBranch size={19}/></div><strong>还没有代码任务</strong><p>裁决方案后，可分派任务并创建独立 worktree。</p></div>}
      </div>
      <div className="inspector-section audit-section"><div className="inspector-section-title"><span>最近审计</span><button onClick={() => setView('审计时间线')}><span className="view-all">查看全部</span>↗</button></div><div className="audit-list">{events.slice(-4).reverse().map((event) => <div className="audit-entry" key={event.Hash}><i className="audit-node cyan-node"/><div><strong>{event.Action}</strong><small>{event.Detail || workspace?.Name}</small><time>{minutes(event.At)}</time></div></div>)}{events.length === 0 && <small className="muted-copy">等待首个操作记录</small>}</div></div>
      <div className="inspector-section provenance"><div className="inspector-section-title"><span>来源审计</span><ShieldCheck size={14}/></div><div className="prov-row"><span>活动角色</span><strong>{currentTask?.Name || '未分派'}</strong></div><div className="prov-row"><span>模型来源</span><strong>{currentTask?.Model || '议事阶段席位'}</strong></div><div className="prov-row"><span>任务分支</span><strong>{currentTask?.Branch || '尚未创建'}</strong></div><div className="prov-row"><span>代码执行</span><strong className="muted-value">{currentTask?.Status || '尚未授权'}</strong></div></div>
      <div className="inspector-foot"><FileCode2 size={14}/><span>本机仓库</span><code>{workspace ? workspace.Path : '尚未选择'}</code></div>
      <div className="git-footer"><span><i/> {workspace?.Path ? 'Git' : '未连接'}</span><span><GitPullRequest size={13}/> 来源记录</span><span className="git-clean">{snapshot.HasKey ? '密钥已保存' : '本机数据'}</span></div>
    </aside>

    {modal === 'workspace' && <Modal title={isImport ? '导入 Git 工作区' : '创建工作区'} onClose={() => setModal('workspace')}><form onSubmit={createWorkspace} className="dialog-form"><label>工作区名称<input autoFocus value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} placeholder="例如：我的项目"/></label><label>本机文件夹路径<input value={workspacePath} onChange={(event) => setWorkspacePath(event.target.value)} placeholder="例如：F:\projects\my-app"/></label><p>{isImport ? '需要选择已有 Git 仓库根目录。' : '目标文件夹不存在时将由应用创建，并初始化独立 Git 仓库。'}</p><div className="dialog-actions"><button type="button" className="outline-button" onClick={() => setModal('')}>取消</button><button className="approve-button" disabled={busy || !workspaceName.trim() || !workspacePath.trim()}>{isImport ? '导入仓库' : '创建工作区'}</button></div></form></Modal>}
    {modal === 'role' && <Modal title={roleIndex < 0 ? '添加 AI 角色' : `角色授权 · ${roleDraft.Name}`} onClose={() => setModal('')}><form onSubmit={saveRole} className="dialog-form"><div className="field-grid"><label>显示名称<input autoFocus value={roleDraft.Name} onChange={(event) => setRoleDraft({ ...roleDraft, Name: event.target.value })} placeholder="例如：审查员"/></label><label>模型 ID<input value={roleDraft.Model} onChange={(event) => setRoleDraft({ ...roleDraft, Model: event.target.value })} placeholder="deepseek-chat"/></label></div><label>职责<input value={roleDraft.Duty} onChange={(event) => setRoleDraft({ ...roleDraft, Duty: event.target.value })} placeholder="负责哪类任务"/></label><label>Skill<input value={roleDraft.Skill} onChange={(event) => setRoleDraft({ ...roleDraft, Skill: event.target.value })} placeholder="可选的技能说明"/></label><label>上下文范围<input value={roleDraft.Scope} onChange={(event) => setRoleDraft({ ...roleDraft, Scope: event.target.value })}/></label><div className="permission-grid">{[['Read','读取授权上下文'],['Write','写入独立工作树'],['Run','请求运行测试'],['Commit','创建本地提交'],['Share','向远端分享']].map(([key, label]) => <label key={key} className="permission-toggle"><input type="checkbox" checked={!!roleDraft[key]} onChange={(event) => setRoleDraft({ ...roleDraft, [key]: event.target.checked })}/>{label}</label>)}</div><p>读取、写入、执行、提交和分享权限分别记录。角色内容不会自动授予工具权限。</p><div className="dialog-actions"><button type="button" className="outline-button" onClick={() => setModal('')}>取消</button><button className="approve-button" disabled={busy}>保存角色</button></div></form></Modal>}
    {modal === 'gateway' && <Modal title="模型网关" onClose={() => setModal('')}><form onSubmit={saveGateway} className="dialog-form"><label>OpenAI 兼容网关地址<input autoFocus type="url" value={gateway.Base} onChange={(event) => setGateway({ ...gateway, Base: event.target.value })} placeholder="https://api.example.com/v1"/></label><label>API 密钥<input type="password" autoComplete="new-password" value={gateway.Key} onChange={(event) => setGateway({ ...gateway, Key: event.target.value })} placeholder={snapshot.HasKey ? '已保存密钥，输入新值以替换' : '密钥由 Windows DPAPI 加密保存在本机'}/></label><p>只允许 HTTPS 或本机 HTTP。内置 Magpie 账号发现默认关闭。</p><div className="dialog-actions"><button type="button" className="outline-button" onClick={() => call('models', {}, '获取模型列表')}>刷新模型</button><button className="approve-button" disabled={busy}>保存网关</button></div>{snapshot.Models?.length > 0 && <div className="model-list">可用模型 {snapshot.Models.slice(0, 12).join(' · ')}</div>}</form></Modal>}
    {modal === 'task' && <Modal title="创建隔离代码任务" onClose={() => setModal('')}><form onSubmit={createTask} className="dialog-form"><label>AI 角色<select value={taskRole} onChange={(event) => setTaskRole(Number(event.target.value))}>{roles.map((role, index) => <option key={role.Name} value={index} disabled={!role.Write || !role.Run}>{role.Name} · {role.Model}{!role.Write ? ' · 无写入权限' : !role.Run ? ' · 无运行权限' : ''}</option>)}</select></label><label>任务说明<textarea autoFocus value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} rows="4" placeholder="说明要在独立工作树中完成的改动"/></label><p>任务角色需要分别获授写入权限和运行权限，执行仍在隔离环境中进行。</p><div className="dialog-actions"><button type="button" className="outline-button" onClick={() => setModal('')}>取消</button><button className="approve-button" disabled={busy || !roles[taskRole]?.Write || !roles[taskRole]?.Run || !taskTitle.trim()}>创建工作树</button></div></form></Modal>}
  </div>;
}

function TaskCard({ task, selected, busy, onSelect, onAction }) {
  const stepsForStatus = task.Status === 'isolated' ? [['execute','请求 AI 写入']] : task.Status === 'written' ? [['inspect','审查差异'],['test','隔离容器测试']] : task.Status === 'tested' ? [['inspect','审查差异']] : task.Status === 'review' ? [['commit','授权本地提交']] : task.Status === 'committed' ? [['merge','授权合入']] : [];
  return <article className={`task-card ${selected ? 'selected' : ''}`} onClick={onSelect}><div className="task-card-top"><div className="task-branch"><GitBranch size={15}/><strong>{task.Branch}</strong></div><span className={`task-status status-${task.Status}`}>{task.Status}</span></div><h3>{task.Title}</h3><div className="task-meta"><span>{task.Name}</span><span>{task.Model}</span><code>{task.Base?.slice(0, 10)}</code></div><p>{task.Output || '等待任务操作'}</p>{task.Files?.length > 0 && <div className="task-files">{task.Files.map((file) => <code key={file}>{file}</code>)}</div>}{task.Commit && <div className="commit-line"><GitPullRequest size={13}/>来源提交 <code>{task.Commit.slice(0, 12)}</code></div>}<div className="task-actions">{stepsForStatus.map(([action, label]) => <button key={action} className={action === 'commit' || action === 'merge' ? 'approve-button' : 'outline-button'} disabled={busy} onClick={(event) => { event.stopPropagation(); onAction(action); }}>{action === 'inspect' ? <FileCode2 size={13}/> : action === 'execute' ? <Sparkles size={13}/> : action === 'test' ? <SquareTerminal size={13}/> : <Check size={13}/ >}{label}</button>)}</div></article>;
}

function Modal({ title, onClose, children }) {
  return <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="modal" role="dialog" aria-modal="true" aria-label={title}><div className="modal-head"><h2>{title}</h2><button onClick={onClose} aria-label="关闭"><X size={17}/></button></div>{children}</section></div>;
}

export default App;


