import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MessageCircle, Megaphone, Paperclip, Pin, Plus, Send, Users } from 'lucide-react';

const EMOJIS = ['👍', '❤️', '😂', '👏', '😮', '😢'];
const currentUser = () => JSON.parse(localStorage.getItem('dreams_user') || '{}');

async function uploadAttachments(files) {
  const uploaded = [];
  for (const file of files) {
    const form = new FormData();
    form.append('file', file);
    const response = await fetch('/api/community/attachments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${localStorage.getItem('dreams_token')}` },
      body: form
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Unable to upload ${file.name}`);
    uploaded.push(data);
  }
  return uploaded;
}

async function downloadAttachment(file) {
  const response = await fetch(file.url, { headers: { Authorization: `Bearer ${localStorage.getItem('dreams_token')}` } });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Unable to download attachment');
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = file.originalName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function MentionField({ value, onChange, people, placeholder, rows = 1, required = false }) {
  const [mention, setMention] = useState('');
  const Tag = rows > 1 ? 'textarea' : 'input';
  function change(event) {
    const next = event.target.value;
    onChange(next);
    const match = next.match(/(?:^|\s)@([\w .-]*)$/);
    setMention(match ? match[1].toLowerCase() : '');
  }
  function insert(name) {
    const start = value.lastIndexOf('@');
    onChange(`${value.slice(0, start)}@${name} `);
    setMention('');
  }
  const matches = mention ? people.filter(person => person.name.toLowerCase().includes(mention)).slice(0, 5) : [];
  return <div className="mention-field">
    <Tag rows={rows > 1 ? rows : undefined} required={required} value={value} onChange={change} placeholder={placeholder} />
    {!!matches.length && <div className="mention-options">{matches.map(person => <button type="button" key={person.id} onClick={() => insert(person.name)}>@{person.name}</button>)}</div>}
  </div>;
}

function Reactions({ reactions = [], userId, onReact }) {
  return <span className="community-reactions">
    {EMOJIS.map(emoji => {
      const count = reactions.filter(reaction => reaction.emoji === emoji).length;
      return <button type="button" key={emoji} className={reactions.some(reaction => reaction.emoji === emoji && reaction.userId === userId) ? 'selected' : ''} aria-label={`React ${emoji}${count ? ` (${count})` : ''}`} onClick={() => onReact(emoji)}>{emoji}{count > 0 && <small>{count}</small>}</button>;
    })}
  </span>;
}

function Attachments({ files = [], onError }) {
  if (!files.length) return null;
  return <div className="community-attachments">{files.map(file => <button type="button" key={file.filename} className="attachment-link" onClick={() => downloadAttachment(file).catch(error => onError(error.message))}><Paperclip size={14}/>{file.originalName}</button>)}</div>;
}

export function Announcements({ api }) {
  const user = currentUser();
  const [posts, setPosts] = useState([]);
  const [people, setPeople] = useState([]);
  const [filter, setFilter] = useState('all');
  const [showArchived, setShowArchived] = useState(false);
  const [compose, setCompose] = useState(false);
  const [editingPost, setEditingPost] = useState(null);
  const [form, setForm] = useState({ type: 'announcement', title: '', body: '', options: ['', ''], deadline: '', anonymous: false, important: false });
  const [files, setFiles] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [parents, setParents] = useState({});
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [showReaders, setShowReaders] = useState({});

  async function load() {
    try {
      const [items, users] = await Promise.all([api(`/announcements${showArchived ? '?includeArchived=true' : ''}`), api('/chat/people')]);
      setPosts(items);
      setPeople(users);
      setError('');
    } catch (failure) { setError(failure.message); }
  }
  useEffect(() => { load(); }, [showArchived]);
  useEffect(() => {
    const refresh = () => load();
    window.addEventListener('dreams-notification', refresh);
    window.addEventListener('dreams-community', refresh);
    return () => {
      window.removeEventListener('dreams-notification', refresh);
      window.removeEventListener('dreams-community', refresh);
    };
  }, [showArchived]);
  useEffect(() => {
    const unseen = posts.filter(post => !(post.readBy || []).includes(user.id));
    if (!unseen.length) return;
    setPosts(current => current.map(post => unseen.some(item => item.id === post.id) ? { ...post, readBy: [...(post.readBy || []), user.id] } : post));
    unseen.forEach(post => api(`/announcements/${post.id}/read`, { method: 'POST' }).catch(failure => setError(failure.message)));
  }, [posts, user.id]);

  const visible = useMemo(() => posts.filter(post => {
    if (filter === 'saved') return (post.bookmarkedBy || []).includes(user.id);
    if (filter === 'polls') return post.type === 'poll';
    if (filter === 'questions') return post.type === 'question';
    return true;
  }).sort((a, b) => Number(!!b.pinnedAt) - Number(!!a.pinnedAt) || String(b.published_at).localeCompare(String(a.published_at))), [posts, filter, user.id]);

  async function publish(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const attachments = await uploadAttachments(files);
      await api(editingPost ? `/announcements/${editingPost.id}` : '/announcements', { method: editingPost ? 'PATCH' : 'POST', body: JSON.stringify({
        ...form, options: form.options.map(item => item.trim()).filter(Boolean),
        deadline: form.deadline ? new Date(form.deadline).toISOString() : null,
        attachments: [...(editingPost?.attachments || []), ...attachments]
      }) });
      setCompose(false); setEditingPost(null); setFiles([]);
      setForm({ type: 'announcement', title: '', body: '', options: ['', ''], deadline: '', anonymous: false, important: false });
      setInfo(editingPost ? 'Your post has been updated.' : 'Your post has been published.');
      await load();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function reply(event, post) {
    event.preventDefault();
    const body = drafts[post.id] || '';
    try {
      await api(`/announcements/${post.id}/replies`, { method: 'POST', body: JSON.stringify({ body, parentReplyId: parents[post.id] || null }) });
      setDrafts(value => ({ ...value, [post.id]: '' })); setParents(value => ({ ...value, [post.id]: null }));
      await load();
    } catch (failure) { setError(failure.message); }
  }
  async function action(path, options) {
    try { await api(path, options); await load(); }
    catch (failure) { setError(failure.message); }
  }
  async function vote(post, optionIndex) {
    try { await api(`/announcements/${post.id}/votes`, { method: 'POST', body: JSON.stringify({ optionIndex }) }); await load(); }
    catch (failure) { setError(failure.message); }
  }
  async function toggleReaction(path, reactions, emoji) {
    try {
      const changed = await api(path, { method: 'POST', body: JSON.stringify({ emoji }) });
      setPosts(current => current.map(post => {
        if (path === `/announcements/${post.id}/reactions`) return { ...post, reactions: changed };
        const replyId = path.split('/replies/')[1]?.split('/')[0];
        if (!replyId || post.id !== path.split('/')[2]) return post;
        return { ...post, replies: post.replies.map(reply => reply.id === replyId ? { ...reply, reactions: changed } : reply) };
      }));
    } catch (failure) { setError(failure.message); }
  }
  const manager = ['System Administrator', 'Managing Director', 'Shareholder-Director', 'Operations Manager'].includes(user.role);
  function editPost(post) {
    setEditingPost(post);
    setForm({ type: post.type || 'announcement', title: post.title, body: post.body, options: post.options || ['', ''], deadline: post.deadline ? new Date(post.deadline).toISOString().slice(0, 16) : '', anonymous: !!post.anonymous, important: !!post.important });
    setFiles([]); setCompose(true);
  }
  async function archivePost(post) {
    if (!confirm(`${post.archivedAt ? 'Restore' : 'Archive'} "${post.title}"?`)) return;
    await action(`/records/announcement/${post.id}/archive`, { method: 'PATCH', body: JSON.stringify({ archived: !post.archivedAt }) });
  }

  return <div className="community-page">
    <div className="page-header has-action"><div><h1>Announcements</h1><p>Company updates, employee questions, and quick polls.</p></div><button className="primary" onClick={() => setCompose(true)}><Plus size={16}/>Create a post</button></div>
    {error && <div className="alert" role="alert">{error}</div>}{info && <div className="success-message" role="status">{info}</div>}
    <div className="community-toolbar">
      <div className="community-tabs">{[['all', 'All posts'], ['polls', 'Polls'], ['questions', 'Questions'], ['saved', 'Bookmarked']].map(([key, label]) => <button type="button" key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}</button>)}</div>
      <button type="button" className="text-button" onClick={() => setShowArchived(value => !value)}>{showArchived ? 'Hide archived' : 'Show archived'}</button>
    </div>
    <div className="community-feed">{visible.map(post => {
      const isPoll = post.type === 'poll';
      const closed = post.deadline && new Date(post.deadline) <= new Date();
      const replies = post.replies || [];
      return <article className={`community-post${post.pinnedAt ? ' pinned' : ''}`} key={post.id}>
        <div className="community-post-top"><span className={`post-kind ${post.type || 'announcement'}`}>{post.type === 'poll' ? 'Poll' : post.type === 'question' ? 'Question' : post.important ? 'Important notice' : 'Announcement'}</span>
          <div className="post-tools">
            {post.pinnedAt && <span className="pinned-label"><Pin size={13}/>Pinned</span>}
            {manager && !post.archivedAt && <button className="text-button" type="button" onClick={() => action(`/announcements/${post.id}/pin`, { method: 'PATCH' })}>{post.pinnedAt ? 'Unpin' : 'Pin'}</button>}
            <button type="button" className="text-button" onClick={() => action(`/announcements/${post.id}/bookmark`, { method: 'PATCH' })}>{(post.bookmarkedBy || []).includes(user.id) ? '★ Saved' : '☆ Save'}</button>
            {(post.published_by === user.id || manager) && <><button type="button" className="text-button" onClick={() => editPost(post)}>Edit</button><button type="button" className="text-button" onClick={() => archivePost(post)}>{post.archivedAt ? 'Restore' : 'Archive'}</button></>}
          </div>
        </div>
        <h2>{post.title}</h2><p className="community-body">{post.body}</p>
        <Attachments files={post.attachments} onError={setError}/>
        <div className="community-byline">By {post.published_name || 'Employee'} · {new Date(post.published_at).toLocaleString()}{post.edited_at ? ' · Edited' : ''}</div>
        {isPoll && <section className="poll-card"><div className="poll-heading"><strong>{post.anonymous ? 'Anonymous poll' : 'Employee poll'}</strong><span>{closed ? 'Voting closed' : post.deadline ? `Closes ${new Date(post.deadline).toLocaleString()}` : 'No closing date'}</span></div>
          {(post.options || []).map((option, index) => {
            const count = post.voteCounts?.[index] || 0;
            const total = (post.voteCounts || []).reduce((sum, number) => sum + number, 0);
            return <div className="poll-option" key={`${post.id}-${index}`}><button type="button" disabled={post.hasVoted || closed} className={post.hasVoted ? 'voted' : ''} onClick={() => vote(post, index)}><span>{option}</span><b>{total ? `${Math.round(count / total * 100)}%` : ''}</b></button><div className="poll-bar"><i style={{ width: `${total ? count / total * 100 : 0}%` }}/></div>{post.hasVoted && <small>{count} vote{count === 1 ? '' : 's'}</small>}</div>;
          })}
          <small>{(post.voteCounts || []).reduce((sum, number) => sum + number, 0)} vote(s) · One vote per employee</small>
        </section>}
        <div className="post-engagement"><Reactions reactions={post.reactions} userId={user.id} onReact={emoji => toggleReaction(`/announcements/${post.id}/reactions`, post.reactions, emoji)}/>
          <button type="button" className="text-button" onClick={() => setShowReaders(value => ({ ...value, [post.id]: !value[post.id] }))}>👁 {post.readBy?.length || 0} read</button>
          {showReaders[post.id] && <span className="reader-names">{(post.readBy || []).map(id => id === user.id ? user.name : people.find(person => person.id === id)?.name).filter(Boolean).join(', ') || 'No readers yet'}</span>}
        </div>
        <section className="post-comments"><h3><MessageCircle size={16}/>{post.type === 'question' ? 'Responses' : 'Comments'} ({replies.length})</h3>
          {replies.map(reply => <div key={reply.id} className={`post-comment${reply.parentReplyId ? ' nested' : ''}`}>
            <strong>{reply.authorName || 'Employee'}</strong><small>{new Date(reply.createdAt).toLocaleString()}</small>
            <p>{reply.body}</p>
            <Reactions reactions={reply.reactions} userId={user.id} onReact={emoji => toggleReaction(`/announcements/${post.id}/replies/${reply.id}/reactions`, reply.reactions, emoji)}/>
            <button type="button" className="text-button" onClick={() => setParents(value => ({ ...value, [post.id]: reply.id }))}>Reply</button>
          </div>)}
          <form className="community-reply-form" onSubmit={event => reply(event, post)}>
            {parents[post.id] && <small>Replying to a comment <button className="text-button" type="button" onClick={() => setParents(value => ({ ...value, [post.id]: null }))}>Cancel</button></small>}
            <MentionField value={drafts[post.id] || ''} onChange={value => setDrafts(current => ({ ...current, [post.id]: value }))} people={people} placeholder="Write a comment… use @name to mention a colleague" required/>
            <button className="secondary" aria-label="Send comment"><Send size={15}/></button>
          </form>
        </section>
      </article>;
    })}{!visible.length && <div className="empty"><Megaphone/><h3>No posts to show</h3></div>}</div>
    {compose && <div className="modal-backdrop"><section className="modal community-compose"><header><h2>{editingPost ? 'Edit post' : 'Create a post'}</h2><button type="button" onClick={() => { setCompose(false); setEditingPost(null); }}>×</button></header><div><form className="form-grid" onSubmit={publish}>
      <label>Post type<select disabled={!!editingPost} value={form.type} onChange={event => setForm(value => ({ ...value, type: event.target.value }))}><option value="announcement">Announcement</option><option value="question">Question / discussion</option><option value="poll">Poll</option></select></label>
      <label className="span">Title<input required maxLength="160" value={form.title} onChange={event => setForm(value => ({ ...value, title: event.target.value }))}/></label>
      <label className="span">{form.type === 'question' ? 'Question details' : 'Message'}<MentionField rows={4} required value={form.body} onChange={body => setForm(value => ({ ...value, body }))} people={people} placeholder="Share details… use @name to mention a colleague"/></label>
      {form.type === 'poll' && <><div className="span poll-compose-options"><strong>Answer choices</strong>{form.options.map((option, index) => <div key={index}><input aria-label={`Choice ${index + 1}`} required value={option} onChange={event => setForm(value => ({ ...value, options: value.options.map((item, itemIndex) => itemIndex === index ? event.target.value : item) }))}/>{form.options.length > 2 && <button type="button" className="text-button" onClick={() => setForm(value => ({ ...value, options: value.options.filter((_, itemIndex) => itemIndex !== index) }))}>Remove</button>}</div>)}{form.options.length < 10 && <button type="button" className="text-button" onClick={() => setForm(value => ({ ...value, options: [...value.options, ''] }))}>Add choice</button>}</div>
        <label>Voting deadline<input type="datetime-local" value={form.deadline} onChange={event => setForm(value => ({ ...value, deadline: event.target.value }))}/></label><label className="check-option"><input type="checkbox" checked={form.anonymous} onChange={event => setForm(value => ({ ...value, anonymous: event.target.checked }))}/>Anonymous voting</label></>}
      {form.type === 'announcement' && <label className="check-option span"><input type="checkbox" checked={form.important} onChange={event => setForm(value => ({ ...value, important: event.target.checked }))}/>Mark as an important notice</label>}
      <label className="span">Attachments (images, PDF, documents; up to 5)<input type="file" multiple accept="image/png,image/jpeg,application/pdf,text/plain,.doc,.docx,.xls,.xlsx,.ppt,.pptx" onChange={event => setFiles(Array.from(event.target.files || []).slice(0, 5))}/></label>
      {files.length > 0 && <p className="span">{files.map(file => file.name).join(' · ')}</p>}
      <div className="form-actions span"><button type="button" className="secondary" onClick={() => { setCompose(false); setEditingPost(null); }}>Cancel</button><button disabled={busy} className="primary">{busy ? 'Saving…' : editingPost ? 'Save changes' : 'Publish'}</button></div>
    </form></div></section></div>}
  </div>;
}

export function Messages({ api }) {
  const user = currentUser();
  const [search, setSearch] = useSearchParams();
  const [people, setPeople] = useState([]);
  const [presence, setPresence] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [messages, setMessages] = useState([]);
  const [selected, setSelected] = useState(search.get('conversation') || '');
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [files, setFiles] = useState([]);
  const [error, setError] = useState('');
  const [newChat, setNewChat] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [members, setMembers] = useState([]);
  useEffect(() => {
    const requested = search.get('conversation');
    if (requested) setSelected(requested);
  }, [search]);

  async function loadThreads() {
    try {
      const [threads, colleagues, online] = await Promise.all([api('/chat/conversations'), api('/chat/people'), api('/chat/presence')]);
      setConversations(threads); setPeople(colleagues); setPresence(online); setError('');
      if (!selected && threads.length) setSelected(threads[0].id);
    } catch (failure) { setError(failure.message); }
  }
  useEffect(() => { loadThreads(); const timer = setInterval(loadThreads, 5000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    setSearch(selected ? { conversation: selected } : {});
    api('/chat/presence', { method: 'POST', body: JSON.stringify({ conversationId: selected || null }) }).catch(failure => setError(failure.message));
    if (!selected) { setMessages([]); return undefined; }
    let active = true;
    const fetchMessages = () => api(`/chat/conversations/${selected}/messages`).then(items => { if (active) setMessages(items); }).catch(failure => { if (active) setError(failure.message); });
    fetchMessages();
    const timer = setInterval(fetchMessages, 2500);
    return () => { active = false; clearInterval(timer); };
  }, [selected]);
  useEffect(() => {
    const timer = setInterval(() => api('/chat/presence', { method: 'POST', body: JSON.stringify({ conversationId: selected || null, typing: false }) }).catch(failure => setError(failure.message)), 20000);
    return () => clearInterval(timer);
  }, [selected]);
  useEffect(() => {
    if (!selected) return undefined;
    const timer = setTimeout(() => api('/chat/presence', { method: 'POST', body: JSON.stringify({ conversationId: selected, typing: !!draft }) }).catch(failure => setError(failure.message)), 350);
    return () => clearTimeout(timer);
  }, [selected, draft]);

  const conversation = conversations.find(item => item.id === selected);
  const displayedName = item => item?.isGroup ? item.title : item?.members?.find(member => member.id !== user.id)?.name || 'Conversation';
  const presenceFor = name => presence.find(item => item.name === name);
  const typing = presence.find(item => item.typing && item.conversationId === selected && item.userId !== user.id);
  async function startConversation(memberIds, isGroup = false) {
    try {
      const created = await api('/chat/conversations', { method: 'POST', body: JSON.stringify({ memberIds, isGroup, title: groupTitle }) });
      setNewChat(false); setMembers([]); setGroupTitle(''); await loadThreads(); setSelected(created.id);
    } catch (failure) { setError(failure.message); }
  }
  async function send(event) {
    event.preventDefault();
    try {
      const attachments = await uploadAttachments(files);
      await api(`/chat/conversations/${selected}/messages`, { method: 'POST', body: JSON.stringify({ body: draft, attachments, replyTo: replyTo?.id || null }) });
      setDraft(''); setFiles([]); setReplyTo(null);
      await api('/chat/presence', { method: 'POST', body: JSON.stringify({ conversationId: selected, typing: false }) });
      const latest = await api(`/chat/conversations/${selected}/messages`); setMessages(latest); await loadThreads();
    } catch (failure) { setError(failure.message); }
  }
  async function react(message, emoji) {
    try {
      const reactions = await api(`/chat/conversations/${selected}/messages/${message.id}/reactions`, { method: 'POST', body: JSON.stringify({ emoji }) });
      setMessages(current => current.map(item => item.id === message.id ? { ...item, reactions } : item));
    } catch (failure) { setError(failure.message); }
  }

  return <div className="chat-page">
    <div className="page-header"><div><h1>Employee chat</h1><p>Private and group conversations with live presence and read status.</p></div><button className="primary" onClick={() => setNewChat(value => !value)}><Plus size={16}/>New chat</button></div>
    {error && <div className="alert" role="alert">{error}</div>}
    {newChat && <section className="new-chat-panel"><header><strong>Start a conversation</strong><button className="text-button" onClick={() => setNewChat(false)}>Close</button></header>
      <label className="group-name">Group name (for groups)<input value={groupTitle} onChange={event => setGroupTitle(event.target.value)} placeholder="Optional for a one-to-one chat"/></label>
      <div className="people-picker">{people.map(person => <label key={person.id}><input type="checkbox" checked={members.includes(person.id)} onChange={event => setMembers(current => event.target.checked ? [...current, person.id] : current.filter(id => id !== person.id))}/>{person.name} <small>{person.role}</small></label>)}</div>
      <button className="primary" disabled={!members.length || (members.length > 1 && !groupTitle.trim())} onClick={() => startConversation(members, members.length > 1)}>Start chat</button>
    </section>}
    <section className="chat-layout">
      <aside className="chat-threads"><h2><Users size={16}/>Conversations</h2>{conversations.map(thread => {
        const name = displayedName(thread), online = presenceFor(name)?.online;
        return <button type="button" key={thread.id} className={thread.id === selected ? 'active' : ''} onClick={() => setSelected(thread.id)}><span className="chat-avatar">{name[0]}</span><span className="thread-copy"><strong>{name}</strong><small>{thread.lastMessage?.body || (thread.isGroup ? `${thread.members.length} members` : 'Start a conversation')}</small></span>{thread.unreadCount > 0 && <i>{thread.unreadCount}</i>}{!thread.isGroup && <em className={online ? 'online' : ''} title={online ? 'Online' : 'Offline'}/>}</button>;
      })}{!conversations.length && <p className="muted">Start a conversation with a colleague.</p>}</aside>
      <section className="chat-room">{conversation ? <>
        <header className="chat-room-head"><span className="chat-avatar">{displayedName(conversation)[0]}</span><div><strong>{displayedName(conversation)}</strong><small>{conversation.isGroup ? conversation.members.map(member => `${member.name} (${presenceFor(member.name)?.online ? 'online' : 'offline'})`).join(' · ') : presenceFor(displayedName(conversation))?.online ? 'Online' : 'Offline'}</small></div></header>
        <div className="chat-messages">{messages.map(message => <article key={message.id} className={`chat-message${message.authorId === user.id ? ' own' : ''}`}>
          <strong>{message.authorName}</strong>{message.replyTo && <small className="message-quoted">↳ Replying to {messages.find(item => item.id === message.replyTo)?.authorName || 'message'}</small>}
          {message.body && <p>{message.body}</p>}<Attachments files={message.attachments} onError={setError}/>
          <small>{new Date(message.createdAt).toLocaleTimeString()} {message.authorId === user.id && (message.readBy?.length > 1 ? `· Read by ${message.readBy.length - 1}` : message.deliveredTo?.length > 1 ? `· Delivered to ${message.deliveredTo.length - 1}` : '· Sent')}</small>
          <div className="message-actions"><Reactions reactions={message.reactions} userId={user.id} onReact={emoji => react(message, emoji)}/><button type="button" className="text-button" onClick={() => setReplyTo(message)}>Reply</button></div>
        </article>)}</div>
        <div className="typing-indicator" aria-live="polite">{typing ? `${typing.name} is typing…` : '\u00a0'}</div>
        {replyTo && <div className="replying-to">Replying to {replyTo.authorName}: {replyTo.body.slice(0, 70)}<button type="button" className="text-button" onClick={() => setReplyTo(null)}>Cancel</button></div>}
        <form className="chat-send" onSubmit={send}><label className="chat-attach" title="Attach files"><Paperclip/><input type="file" multiple accept="image/png,image/jpeg,application/pdf,text/plain,.doc,.docx,.xls,.xlsx,.ppt,.pptx" onChange={event => setFiles(Array.from(event.target.files || []).slice(0, 5))}/></label><MentionField rows={2} value={draft} onChange={setDraft} people={people} placeholder="Write a message… use @name to mention a colleague"/><button className="primary" aria-label="Send message"><Send size={16}/></button></form>
        {files.length > 0 && <small className="chat-file-label">{files.map(file => file.name).join(' · ')}</small>}
      </> : <div className="empty"><MessageCircle/><h3>Select a conversation</h3></div>}</section>
    </section>
  </div>;
}
