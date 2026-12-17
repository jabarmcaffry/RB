import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Image as ImageIcon, Info, Search, SendHorizontal, SquarePen, X } from 'lucide-react';
import { Avatar } from '../../shared/ui/Avatar';
import { VerifiedBadge } from '../../shared/ui/VerifiedBadge';
import './messages.css';

// Design preview only: nothing here is stored or sent. Real conversations replace PREVIEW later.
type PreviewMessage = { id: string; mine: boolean; text: string; time: string };
type PreviewConversation = { id: string; name: string; username: string; verified?: boolean; time: string; unread: number; request?: boolean; messages: PreviewMessage[] };

const PREVIEW: PreviewConversation[] = [
  { id: 'preview-1', name: 'Maya Chen', username: 'maya', verified: true, time: '2m', unread: 2, messages: [
    { id: 'a', mine: false, text: 'Hey! Loved your last post about the launch.', time: '9:41 AM' },
    { id: 'b', mine: true, text: 'Thank you! Still tweaking a few things before it goes out.', time: '9:43 AM' },
    { id: 'c', mine: false, text: 'Want a second pair of eyes on the video cut?', time: '9:44 AM' },
    { id: 'd', mine: false, text: 'I have some time this afternoon.', time: '9:44 AM' },
  ] },
  { id: 'preview-2', name: 'Jordan Blake', username: 'jordan', time: '1h', unread: 0, messages: [
    { id: 'a', mine: true, text: 'Are we still on for Thursday?', time: 'Yesterday' },
    { id: 'b', mine: false, text: 'Yes, see you then.', time: 'Yesterday' },
  ] },
  { id: 'preview-3', name: 'Studio Team', username: 'studio', time: '3d', unread: 0, messages: [
    { id: 'a', mine: false, text: 'New build is up for review.', time: 'Mon' },
  ] },
  { id: 'preview-4', name: 'Sam Rivera', username: 'sam', time: '1w', unread: 0, request: true, messages: [
    { id: 'a', mine: false, text: 'Hi, can I ask you about your setup?', time: 'Last week' },
  ] },
];

const lastText = (conversation: PreviewConversation) => conversation.messages[conversation.messages.length - 1]?.text || '';

export function MessagesPage({ conversationId, onOpen, onClose, notify }: { conversationId: string; onOpen: (id: string) => void; onClose: () => void; notify: (message: string) => void }) {
  const [filter, setFilter] = useState<'all' | 'unread' | 'requests'>('all');
  const [query, setQuery] = useState('');
  const [composeOpen, setComposeOpen] = useState(false);
  const conversation = PREVIEW.find(item => item.id === conversationId);
  if (conversationId) return <MessageThread conversation={conversation} onBack={onClose} notify={notify} />;

  const needle = query.trim().toLowerCase();
  const visible = PREVIEW.filter(item => (filter === 'requests' ? item.request : !item.request) && (filter !== 'unread' || item.unread > 0)
    && (!needle || item.name.toLowerCase().includes(needle) || item.username.toLowerCase().includes(needle) || lastText(item).toLowerCase().includes(needle)));
  const requestCount = PREVIEW.filter(item => item.request).length;

  return <div className="messages-page">
    <header className="messages-header">
      <h1>Messages</h1>
      <button type="button" className="icon-button" aria-label="New message" onClick={() => setComposeOpen(true)}><SquarePen size={20} /></button>
    </header>
    <label className="messages-search"><Search size={16} aria-hidden="true" /><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search messages" aria-label="Search messages" /></label>
    <div className="messages-filters" role="group" aria-label="Filter conversations">
      <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button>
      <button type="button" aria-pressed={filter === 'unread'} onClick={() => setFilter('unread')}>Unread</button>
      <button type="button" aria-pressed={filter === 'requests'} onClick={() => setFilter('requests')}>Requests{requestCount > 0 && <span className="messages-filter-count">{requestCount}</span>}</button>
    </div>
    {visible.length ? <ul className="messages-list">{visible.map(item => <li key={item.id}>
      <button type="button" className={`messages-row${item.unread ? ' unread' : ''}`} onClick={() => onOpen(item.id)}>
        <Avatar name={item.name} size="medium" />
        <span className="messages-row-main">
          <span className="messages-row-top"><strong>{item.name}<VerifiedBadge verified={item.verified} /></strong><span className="messages-row-handle">@{item.username}</span><time>{item.time}</time></span>
          <span className="messages-row-preview">{lastText(item)}</span>
        </span>
        {item.unread > 0 && <span className="messages-unread" aria-label={`${item.unread} unread`}>{item.unread}</span>}
      </button>
    </li>)}</ul> : <div className="messages-empty" role="status">
      <strong>{filter === 'requests' ? 'No message requests' : filter === 'unread' ? 'You’re all caught up' : needle ? 'No conversations found' : 'No messages yet'}</strong>
      <p>{filter === 'requests' ? 'Messages from people you don’t follow will show up here.' : needle ? 'Try a different name or word.' : 'Start a conversation with someone you follow.'}</p>
    </div>}
    <p className="messages-preview-note">Design preview. Messaging isn’t connected yet, so nothing is sent or saved.</p>
    {composeOpen && <div className="messages-sheet-layer" onKeyDown={event => { if (event.key === 'Escape') setComposeOpen(false); }}>
      <button type="button" className="messages-sheet-backdrop" aria-label="Close new message" onClick={() => setComposeOpen(false)} />
      <div className="messages-sheet" role="dialog" aria-modal="true" aria-label="New message">
        <div className="messages-sheet-head"><strong>New message</strong><button type="button" className="icon-button" aria-label="Close" onClick={() => setComposeOpen(false)}><X size={20} /></button></div>
        <label className="messages-search"><Search size={16} aria-hidden="true" /><input autoFocus type="search" placeholder="Search people" aria-label="Search people" /></label>
        <p className="messages-sheet-note">Search for someone you follow to start a conversation.</p>
      </div>
    </div>}
  </div>;
}

function MessageThread({ conversation, onBack, notify }: { conversation?: PreviewConversation; onBack: () => void; notify: (message: string) => void }) {
  const [sent, setSent] = useState<PreviewMessage[]>([]);
  const [text, setText] = useState('');
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messages = useMemo(() => [...(conversation?.messages || []), ...sent], [conversation, sent]);

  useEffect(() => {
    const viewport = window.visualViewport, root = document.documentElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const update = () => { if (!viewport) return; root.style.setProperty('--vv-height', `${viewport.height}px`); root.style.setProperty('--vv-top', `${viewport.offsetTop}px`); };
    update();
    viewport?.addEventListener('resize', update); viewport?.addEventListener('scroll', update);
    return () => { viewport?.removeEventListener('resize', update); viewport?.removeEventListener('scroll', update); root.style.removeProperty('--vv-height'); root.style.removeProperty('--vv-top'); document.body.style.overflow = previousOverflow; };
  }, []);
  useLayoutEffect(() => { const body = bodyRef.current; if (body) body.scrollTop = body.scrollHeight; }, [messages.length]);
  useLayoutEffect(() => { const input = inputRef.current; if (!input) return; input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 120)}px`; }, [text]);

  if (!conversation) return <div className="messages-thread"><header className="messages-thread-header"><button type="button" className="icon-button" aria-label="Back to messages" onClick={onBack}><ArrowLeft size={21} /></button><strong>Messages</strong></header><div className="messages-empty" role="status"><strong>Conversation not found</strong><p>It may have been deleted.</p></div></div>;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = text.trim();
    if (!value) return;
    setSent(current => [...current, { id: `local-${current.length}`, mine: true, text: value, time: 'Now' }]);
    setText('');
    notify('Preview only. Messages aren’t sent yet.');
  };

  return <div className="messages-thread">
    <header className="messages-thread-header">
      <button type="button" className="icon-button" aria-label="Back to messages" onClick={onBack}><ArrowLeft size={21} /></button>
      <Avatar name={conversation.name} size="small" />
      <span className="messages-thread-person"><strong>{conversation.name}<VerifiedBadge verified={conversation.verified} /></strong><small>@{conversation.username}</small></span>
      <button type="button" className="icon-button" aria-label="Conversation details" onClick={() => notify('Conversation details are coming soon.')}><Info size={20} /></button>
    </header>
    <div ref={bodyRef} className="messages-thread-body" role="log" aria-label={`Conversation with ${conversation.name}`}>
      <div className="messages-day">Today</div>
      {messages.map((message, index) => {
        const previous = messages[index - 1], grouped = previous && previous.mine === message.mine;
        return <div key={message.id} className={`message-bubble-row${message.mine ? ' mine' : ''}${grouped ? ' grouped' : ''}`}><div className="message-bubble">{message.text}</div><time>{message.time}</time></div>;
      })}
    </div>
    <form className="messages-composer" onSubmit={submit}>
      <button type="button" className="icon-button" aria-label="Add photo or video" onClick={() => notify('Attachments are coming soon.')}><ImageIcon size={22} /></button>
      <textarea ref={inputRef} rows={1} value={text} onChange={event => setText(event.target.value)} placeholder="Message" aria-label={`Message ${conversation.name}`} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && window.matchMedia('(pointer:fine)').matches) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
      <button type="submit" className="messages-send" aria-label="Send message" disabled={!text.trim()}><SendHorizontal size={19} /></button>
    </form>
  </div>;
}
