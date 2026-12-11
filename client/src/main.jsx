import React, { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { BrowserRouter, Routes, Route, NavLink, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  LayoutDashboard, Package, ShoppingCart, ClipboardList, Users, WalletCards,
  CalendarDays, CheckSquare, Megaphone, FileText, BarChart3, Settings,
  Warehouse, ArrowLeftRight, Bell, LogOut, Menu, Search, Plus, ChevronDown, MessageCircle,
  RefreshCw, ShieldAlert, CreditCard, Trash2, Edit3, Users as UsersIcon,
  Receipt, ClipboardCheck
} from 'lucide-react';
import { Announcements, Messages } from './Community.jsx';
import './styles.css';

const API = '/api';
const BRAND_LOGO = '/logo-gold-ohne-text.png';
const SalesTrendChart = lazy(()=>import('./SalesTrendChart.jsx'));
const getToken = () => localStorage.getItem('dreams_token');
async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}`, ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || 'Request failed');
    error.data = data;
    throw error;
  }
  return data;
}

function Login({ setUser }) {
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const navigate=useNavigate();
  async function submit(e){
    e.preventDefault(); setLoading(true);setError('');
    try {
      const data=await fetch(`${API}/auth/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})}).then(r=>r.json());
      if(!data.token) throw new Error(data.error||'Login failed');
      localStorage.setItem('dreams_token',data.token);localStorage.setItem('dreams_user',JSON.stringify(data.user));
      setUser(data.user);navigate('/');
    } catch(e){setError(e.message);} finally{setLoading(false);}
  }
  return <main className="login-page">
    <section className="login-brand"><img className="brand-icon hero" src={BRAND_LOGO} alt="Dreams Sanitary Panties"/><h1>Dreams</h1><p>Sanitary Panties · Business Management</p></section>
    <form className="login-card" onSubmit={submit}>
      <div className="login-icon"><img className="brand-icon" src={BRAND_LOGO} alt=""/></div>
      <h2>Welcome back</h2><p>Sign in to manage company operations</p>
      {error&&<div className="alert">{error}</div>}
      <label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required /></label>
      <label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required /></label>
      <button className="primary full" disabled={loading}>{loading?'Signing in…':'Sign in'}</button>
    </form>
  </main>;
}

const nav=[
  {label:'Overview',to:'/',icon:LayoutDashboard,permission:'dashboard.read'},
  {label:'POS',to:'/pos',icon:ShoppingCart,permission:'pos.use'},
  {label:'Orders',to:'/orders',icon:ClipboardList,permission:'orders.read'},
  {label:'Inventory',to:'/inventory',icon:Package,permission:'inventory.read'},
  {label:'Stock adjustments',to:'/stock-adjustments',icon:ShieldAlert,permission:'stock-adjustments.read'},
  {label:'Stocktaking',to:'/stocktaking',icon:ClipboardList,permission:'stocktaking.read'},
  {label:'Stock transfers',to:'/transfers',icon:ArrowLeftRight,permission:'transfers.read'},
  {label:'Receipts',to:'/receipts',icon:Receipt,permission:'receipts.read'},
  {label:'Returns',to:'/returns',icon:Trash2,permission:'finance.read'},
  {label:'Customers',to:'/customers',icon:Users,permission:'customers.read'},
  {label:'Finance',to:'/finance',icon:WalletCards,permission:'finance.read'},
  {label:'Accounting',to:'/accounting',icon:BarChart3,permission:'finance.read'},
  {label:'Employees',to:'/employees',icon:UsersIcon,permission:'employees.read'},
  {label:'Attendance',to:'/attendance',icon:CalendarDays,permission:'attendance.read'},
  {label:'Leave',to:'/leave',icon:CheckSquare,permission:'leave.read'},
  {label:'Calendar',to:'/calendar',icon:CalendarDays,permission:'calendar.read'},
  {label:'Tasks',to:'/tasks',icon:CheckSquare,permission:'tasks.read'},
  {label:'Projects',to:'/projects',icon:Package,permission:'projects.read'},
  {label:'Announcements',to:'/announcements',icon:Megaphone,permission:'announcements.read'},
  {label:'Messages',to:'/messages',icon:MessageCircle,permission:'announcements.read'},
  {label:'Documents',to:'/documents',icon:FileText,permission:'documents.read'},
  {label:'Reports',to:'/reports',icon:BarChart3,permission:'reports.read'},
  {label:'Audit controls',to:'/audit',icon:ClipboardCheck,permission:'settings.manage'},
  {label:'Pricing',to:'/pricing',icon:CreditCard,permission:'pricing.read'},
  {label:'Role permissions',to:'/role-permissions',icon:Bell,permission:'settings.manage'},
  {label:'Settings',to:'/settings',icon:Settings,permission:'settings.manage'},
];
function Shell({user,setUser,permissions,children}) {
  const [open,setOpen]=useState(false);const navigate=useNavigate();
  const [searchTerm,setSearchTerm]=useState('');const [searchMatches,setSearchMatches]=useState([]);const [searchOpen,setSearchOpen]=useState(false);const [searchBusy,setSearchBusy]=useState(false);const [searchError,setSearchError]=useState('');
  const [notifications,setNotifications]=useState([]);const [notificationsOpen,setNotificationsOpen]=useState(false);const [notificationError,setNotificationError]=useState('');
  const [notificationPreferences,setNotificationPreferences]=useState(null);const [preferencesOpen,setPreferencesOpen]=useState(false);
  const searchRoot=useRef(null);
  useEffect(()=>{
    let active=true;
    const query=searchTerm.trim();
    if(query.length<2){setSearchMatches([]);setSearchBusy(false);setSearchError('');return()=>{active=false}}
    setSearchBusy(true);setSearchError('');
    const timer=setTimeout(()=>{
      api(`/search?q=${encodeURIComponent(query)}`).then(matches=>{if(active)setSearchMatches(matches)}).catch(error=>{if(active)setSearchError(error.message)}).finally(()=>{if(active)setSearchBusy(false)});
    },250);
    return()=>{active=false;clearTimeout(timer)};
  },[searchTerm]);
  useEffect(()=>{
    function closeSearch(event){if(!searchRoot.current?.contains(event.target))setSearchOpen(false)}
    document.addEventListener('pointerdown',closeSearch);
    return()=>document.removeEventListener('pointerdown',closeSearch);
  },[]);
  useEffect(()=>{
    let active=true;
    const controller=new AbortController();
    const loadNotifications=()=>api('/notifications').then(value=>{if(active){setNotifications(value);setNotificationError('')}}).catch(error=>{if(active)setNotificationError(error.message)});
    async function listenForNotifications(){
      while(active){
        try{
          await loadNotifications();
          const response=await fetch(`${API}/database/changes`,{headers:{Authorization:`Bearer ${getToken()}`},signal:controller.signal});
          if(!response.ok)throw new Error(`Notification stream failed (${response.status})`);
          if(!response.body)throw new Error('Live notifications are not supported by this browser');
          const reader=response.body.getReader();
          const decoder=new TextDecoder();
          let buffer='';
          while(active){
            const {value,done}=await reader.read();
            if(done)break;
            buffer+=decoder.decode(value,{stream:true});
            const events=buffer.split(/\r?\n\r?\n/);
            buffer=events.pop()||'';
            for(const event of events){
              const data=event.split(/\r?\n/).find(line=>line.startsWith('data: '));
              if(!data)continue;
              if(event.split(/\r?\n/).some(line=>line.trim()==='event: community')){
                window.dispatchEvent(new CustomEvent('dreams-community',{detail:JSON.parse(data.slice(6))}));
                continue;
              }
              if(!event.split(/\r?\n/).some(line=>line.trim()==='event: notification'))continue;
              const notification=JSON.parse(data.slice(6));
              setNotifications(current=>[notification,...current.filter(item=>item.id!==notification.id)].slice(0,100));
              window.dispatchEvent(new CustomEvent('dreams-notification',{detail:notification}));
              if(document.hidden&&'Notification' in window&&Notification.permission==='granted'){
                const alert=new Notification(notification.title,{body:notification.body||'',tag:notification.id});
                alert.onclick=()=>{window.focus();navigate(notification.href||'/announcements');alert.close()};
              }
            }
          }
        }catch(error){
          if(!active||error.name==='AbortError')return;
          console.error('Live notifications are unavailable:',error);
          if(active)setNotificationError('Live updates are reconnecting.');
        }
        if(active)await new Promise(resolve=>setTimeout(resolve,3000));
      }
    }
    listenForNotifications();
    return()=>{active=false;controller.abort()};
  },[user?.id]);
  function logout(){localStorage.clear();setUser(null);navigate('/login');}
  async function openNotifications(){
    setNotificationsOpen(value=>!value);
    if('Notification' in window&&Notification.permission==='default')await Notification.requestPermission();
    api('/notifications').then(setNotifications).catch(error=>setNotificationError(error.message));
  }
  async function openNotification(notification){
    try{
      await api(`/notifications/${encodeURIComponent(notification.id)}`,{method:'PATCH'});
      setNotifications(current=>current.map(item=>item.id===notification.id?{...item,read:true}:item));
      setNotificationsOpen(false);
      navigate(notification.href||'/announcements');
    }catch(error){setNotificationError(error.message)}
  }
  async function markAllNotificationsRead(){
    try{
      await api('/notifications/read-all',{method:'POST'});
      setNotifications(current=>current.map(item=>({...item,read:true})));
    }catch(error){setNotificationError(error.message)}
  }
  async function toggleNotificationPreference(key){
    const updated={...notificationPreferences,[key]:!notificationPreferences[key]};
    try{const saved=await api('/notifications/preferences',{method:'PATCH',body:JSON.stringify({[key]:updated[key]})});setNotificationPreferences(saved)}
    catch(error){setNotificationError(error.message)}
  }
  const mobileNav=nav.filter(item=>['/','/pos','/orders','/inventory'].includes(item.to)&&permissions.includes(item.permission));
  return <div className="shell">
    {open&&<button className="sidebar-backdrop" aria-label="Close navigation" onClick={()=>setOpen(false)}/>}
    <aside id="main-navigation" className={open?'sidebar open':'sidebar'}>
      <div className="side-brand"><img className="brand-icon sidebar-logo" src={BRAND_LOGO} alt=""/><div><strong>Dreams</strong><span>Sanitary Panties · BMS</span></div></div>
      <nav>{nav.filter(item=>permissions.includes(item.permission)).map(n=>{const Icon=n.icon;return <NavLink key={n.to} to={n.to} end={n.to==='/'} onClick={()=>setOpen(false)}><Icon size={18}/><span>{n.label}</span></NavLink>})}</nav>
      <button className="logout" onClick={logout}><LogOut size={18}/>Sign out</button>
    </aside>
    <section className="workspace">
      <header className="topbar"><button className="menu" aria-label={open?'Close navigation':'Open navigation'} aria-expanded={open} aria-controls="main-navigation" onClick={()=>setOpen(!open)}><Menu/></button>
        <div className="search global-search" ref={searchRoot}>
          <Search size={17}/><input aria-label="Search customers, orders, products, and receipts" aria-expanded={searchOpen} aria-controls="global-search-results" placeholder="Search customers, orders, products…" value={searchTerm} onFocus={()=>setSearchOpen(true)} onChange={event=>{setSearchTerm(event.target.value);setSearchOpen(true)}} onKeyDown={event=>{if(event.key==='Escape')setSearchOpen(false)}}/>
          {searchOpen&&searchTerm.trim().length>=2&&<div id="global-search-results" className="search-results" role="listbox" aria-label="Search results">
            {searchBusy?<p>Searching…</p>:searchError?<p role="alert">{searchError}</p>:searchMatches.length?searchMatches.map((match,index)=><button type="button" role="option" aria-selected="false" key={`${match.type}-${match.title}-${index}`} onClick={()=>{navigate(match.href);setSearchTerm('');setSearchOpen(false)}}><strong>{match.type}</strong><span>{match.title}</span>{match.detail&&<small>{match.detail}</small>}</button>):<p>No matching records found.</p>}
          </div>}
        </div>
        <div className="notification-menu">
          <button type="button" className="icon-btn notification-trigger" aria-label={`Notifications${notifications.some(item=>!item.read)?`, ${notifications.filter(item=>!item.read).length} unread`:''}`} aria-expanded={notificationsOpen} onClick={openNotifications}><Bell size={19}/>{notifications.some(item=>!item.read)&&<i>{notifications.filter(item=>!item.read).length}</i>}</button>
          {notificationsOpen&&<section className="notification-popover" aria-label="Notifications">
            <header><strong>Notifications</strong><div><button type="button" className="text-button" onClick={async()=>{try{setNotificationPreferences(await api('/notifications/preferences'));setPreferencesOpen(value=>!value)}catch(error){setNotificationError(error.message)}}}>Preferences</button><button type="button" className="text-button" onClick={markAllNotificationsRead}>Mark all read</button></div></header>
            {notificationError&&<p className="notification-error" role="alert">{notificationError}</p>}
            {'Notification' in window&&<small className="notification-permission">{Notification.permission==='granted'?'Desktop alerts enabled':Notification.permission==='denied'?'Enable alerts in your browser settings':'Allow browser alerts from this device'}</small>}
            {preferencesOpen&&notificationPreferences&&<div className="notification-preferences">{[['mentions','Mentions'],['replies','Comment replies'],['messages','Private messages'],['announcements','Announcements'],['reactions','Reactions']].map(([key,label])=><label key={key}><input type="checkbox" checked={notificationPreferences[key]!==false} onChange={()=>toggleNotificationPreference(key)}/>{label}</label>)}</div>}
            <div className="notification-items">{notifications.length?notifications.map(item=><button type="button" key={item.id} className={`notification-item${item.read?'':' unread'}`} onClick={()=>openNotification(item)}><strong>{item.title}</strong><span>{item.body}</span><small>{new Date(item.createdAt).toLocaleString()}</small></button>):<p className="notification-empty">You’re all caught up.</p>}</div>
          </section>}
        </div>
        <div className="profile"><div className="avatar">{user.name?.[0]}</div><div><strong>{user.name}</strong><span>{user.role}</span></div><ChevronDown size={15}/></div>
      </header>
      <main className="content">{children}</main>
      <nav className="mobile-nav" aria-label="Main navigation">
        {mobileNav.map(item=>{const Icon=item.icon;return <NavLink key={item.to} to={item.to} end={item.to==='/'}><Icon size={19}/><span>{item.label==='Overview'?'Home':item.label}</span></NavLink>})}
        <button type="button" aria-expanded={open} aria-controls="main-navigation" onClick={()=>setOpen(!open)}><Menu size={19}/><span>More</span></button>
      </nav>
    </section>
  </div>;
}

function PageHeader({title,subtitle,action}){return <div className={action?'page-header has-action':'page-header'}><div><h1>{title}</h1>{subtitle&&<p>{subtitle}</p>}</div>{action}</div>}
function EmptyTable({title='No records found'}){return <div className="empty"><Package/><h3>{title}</h3></div>}
function Modal({title,onClose,children,className=''}){return <div className={`modal-backdrop${className?` ${className}-backdrop`:''}`}><section className={`modal ${className}`}><header><h2>{title}</h2><button onClick={onClose}>×</button></header><div>{children}</div></section></div>}
async function setArchived(type,id,archived){return api(`/records/${type}/${encodeURIComponent(id)}/archive`,{method:'PATCH',body:JSON.stringify({archived})})}
function ArchiveToggle({showArchived,onChange}){return <button className="secondary archive-toggle" type="button" onClick={()=>onChange(!showArchived)}>{showArchived?'Hide archived records':'Show archived records'}</button>}
function InlineSearch({value,onChange,placeholder,ariaLabel}){return <label className="inline-search"><Search size={16}/><input aria-label={ariaLabel||placeholder} placeholder={placeholder} value={value} onChange={event=>onChange(event.target.value)}/></label>}
function selectOptionText(children){
  return React.Children.toArray(children).map(child=>typeof child==='string'||typeof child==='number'?child:React.isValidElement(child)?selectOptionText(child.props.children):'').join('');
}
function getSelectOptions(children,group='',groupDisabled=false){
  const options=[];
  React.Children.forEach(children,child=>{
    if(!React.isValidElement(child))return;
    if(child.type==='optgroup'){
      const label=child.props.label||'';
      getSelectOptions(child.props.children,label,groupDisabled||child.props.disabled).forEach(option=>options.push(option));
    }else if(child.type==='option'){
      options.push({value:String(child.props.value??selectOptionText(child.props.children)),label:selectOptionText(child.props.children),group,disabled:groupDisabled||child.props.disabled});
    }
  });
  return options;
}
function CustomSelect({children,options:providedOptions,value,onChange,required=false,disabled=false,placeholder='Choose an option',className='',...props}){
  const options=providedOptions?providedOptions.map(option=>({...option,value:String(option.value),group:option.group||''})):getSelectOptions(children);
  const validationOptions=providedOptions?providedOptions.map((option,index)=><option key={`${option.value}-${index}`} value={String(option.value)}>{option.label}</option>):children;
  const id=useId();
  const trigger=useRef(null);
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [position,setPosition]=useState({left:12,top:12,width:280});
  const controlledValue=value!==undefined?String(value):String(options.find(option=>option.selected)?.value??options[0]?.value??'');
  const selected=options.find(option=>option.value===controlledValue);
  const filteredOptions=options.filter(option=>`${option.label} ${option.group||''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const matches=filteredOptions.slice(0,100);
  function close(){setOpen(false);setQuery('')}
  function showOptions(){
    if(disabled)return;
    const rect=trigger.current?.getBoundingClientRect();
    if(rect){
      const width=Math.min(Math.max(rect.width,280),window.innerWidth-24);
      const height=Math.min(420,window.innerHeight*.65);
      setPosition({
        left:Math.max(12,Math.min(rect.left,window.innerWidth-width-12)),
        top:Math.max(12,Math.min(rect.bottom+6,window.innerHeight-height-12)),
        width
      });
    }
    setOpen(true);
    setQuery('');
  }
  function choose(option){
    if(option.disabled)return;
    onChange?.({target:{value:option.value}});
    close();
  }
  useEffect(()=>{
    if(!open)return undefined;
    function onKeyDown(event){if(event.key==='Escape'){event.stopPropagation();close()}}
    window.addEventListener('keydown',onKeyDown);
    return()=>window.removeEventListener('keydown',onKeyDown);
  },[open]);
  return <div className={`system-select ${className}`}>
    <button {...props} ref={trigger} type="button" className="system-select-trigger" aria-haspopup="listbox" aria-expanded={open} aria-controls={id} aria-label={props['aria-label']} disabled={disabled} onClick={open?close:showOptions}>
      <span>{selected?.label||placeholder}</span><ChevronDown size={16} aria-hidden="true"/>
    </button>
    <select className="system-select-validation" aria-hidden="true" tabIndex={-1} required={required} disabled={disabled} value={controlledValue} onChange={()=>{}}>{validationOptions}</select>
    {open&&createPortal(<div className="system-select-layer" onMouseDown={event=>{if(event.target===event.currentTarget)close()}}>
      <div className="system-select-panel" style={{'--select-panel-left':`${position.left}px`,'--select-panel-top':`${position.top}px`,'--select-panel-width':`${position.width}px`}} role="dialog" aria-modal="true" aria-label="Select an option">
        <div className="system-select-search"><Search size={17} aria-hidden="true"/><input autoFocus aria-label="Search options" placeholder="Search options…" value={query} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&matches.length===1){event.preventDefault();choose(matches[0])}}}/><button type="button" aria-label="Close options" onClick={close}>×</button></div>
        <div id={id} className="system-select-options" role="listbox" aria-label={props['aria-label']||'Options'}>
          {matches.length?matches.map((option,index)=><React.Fragment key={`${option.value}-${index}`}>
            {option.group&&(index===0||matches[index-1].group!==option.group)&&<div className="system-select-group">{option.group}</div>}
            <button type="button" role="option" aria-selected={option.value===controlledValue} disabled={option.disabled} onClick={()=>choose(option)}><span className="system-select-option-copy"><span>{option.label}</span>{option.detail&&<small>{option.detail}</small>}</span>{option.value===controlledValue&&<span className="system-select-check" aria-hidden="true">✓</span>}</button>
          </React.Fragment>):<p>No matching options</p>}
          {filteredOptions.length>matches.length&&<p>Showing the first 100 options. Refine your search.</p>}
        </div>
      </div>
    </div>,document.body)}
  </div>;
}
function SearchableSelect({value,options,onChange,placeholder,ariaLabel,disabled=false}) {
  return <CustomSelect value={value} options={options} onChange={event=>onChange(event.target.value)} placeholder={placeholder} aria-label={ariaLabel} disabled={disabled}/>;
}
function ReceiptSlip({receipt,paperWidth,onPaperWidthChange,onPrint}){
  const money=value=>`KSh ${Number(value||0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  const timestamp=new Date(receipt.created_at);
  return <>
    <label className="receipt-paper-control">Receipt printer paper width<CustomSelect value={paperWidth} onChange={e=>onPaperWidthChange(e.target.value)}><option value="58">58 mm</option><option value="80">80 mm</option></CustomSelect></label>
    <div className={`receipt-print receipt-paper-${paperWidth}`}>
      <header><h2>{receipt.companyProfile?.name||'Dreams Sanitary Panties'}</h2>
        <p>{receipt.companyProfile?.phone||''}{receipt.companyProfile?.email?` · ${receipt.companyProfile.email}`:''}</p>
        {receipt.companyProfile?.address&&<p>{receipt.companyProfile.address}</p>}
        <strong>SALES RECEIPT</strong>
      </header>
      <div className="receipt-meta">
        <span><b>Receipt</b>{receipt.receipt_number}</span>
        <span><b>Date / time</b>{Number.isNaN(timestamp.getTime())?'—':timestamp.toLocaleString(undefined,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}</span>
        <span><b>Location</b>{receipt.location_name||receipt.locationName||'—'}</span>
        <span><b>Sold by</b>{receipt.cashier_name||receipt.cashierName||'—'}</span>
        <span><b>Customer</b>{receipt.customer_name||receipt.customerName||'Walk-in customer'}</span>
      </div>
      <table className="receipt-items"><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody>
        {(receipt.items||[]).map((item,index)=><tr key={item.id||index}>
          <td><strong>{item.name||'Item'}</strong>{item.size&&<small>{item.size}</small>}<small>{money(item.unitPrice)} each</small></td>
          <td>{item.quantity} {item.cartonId?'carton':'pack'}</td><td>{money(item.totalAmount??Number(item.quantity)*Number(item.unitPrice))}</td>
        </tr>)}
      </tbody></table>
      <div className="receipt-total">
        <span>Subtotal</span><b>{money(receipt.subtotal)}</b>
        <span>Discount</span><b>{money(receipt.discount)}</b>
        <strong>Total</strong><strong>{money(receipt.total)}</strong>
      </div>
      <div className="receipt-payments">{(receipt.payments||[]).map((payment,index)=><p key={payment.id||index}>{payment.method}: {money(payment.amount)}{payment.referenceCode?` · Ref: ${payment.referenceCode}`:''}</p>)}</div>
      <p>Amount paid: {money(receipt.amountPaid)} · Balance due: {money(receipt.balanceDue)}</p>
      <p className="receipt-thanks">Thank you for choosing Dreams Sanitary Panties.</p>
      <button className="primary" type="button" onClick={onPrint}>Print / reprint receipt</button>
    </div>
  </>;
}

function Dashboard(){
  const [data,setData]=useState(null);const [error,setError]=useState('');
  const [announcements,setAnnouncements]=useState([]);const [announcementError,setAnnouncementError]=useState('');
  useEffect(()=>{api('/dashboard').then(setData).catch(e=>setError(e.message));api('/announcements').then(setAnnouncements).catch(e=>setAnnouncementError(e.message));},[]);
  const chart=data?.salesTrend?.length ? data.salesTrend : [];
  if(error)return <div className="alert">{error}</div>;
  return <>
    <PageHeader title="Good morning" subtitle="Here is what is happening with Dreams today." action={<button className="primary" onClick={()=>location.href='/reports'}><BarChart3 size={17}/>View reports</button>}/>
    <div className="kpis">
      <article><span>Today's sales</span><strong>KSh {Number(data?.sales?.today_sales||0).toLocaleString()}</strong><small className="positive">Live revenue</small></article>
      <article><span>Total stock</span><strong>{Number(data?.totalPacks||0).toLocaleString()} packs</strong><small>Across all locations</small></article>
      <article><span>Transactions today</span><strong>{data?.sales?.today_transactions||0}</strong><small>Completed sales</small></article>
      <article><span>Low stock alerts</span><strong>{data?.lowStockCount||0}</strong><small className={data?.lowStockCount?'negative':''}>Requires attention</small></article>
    </div>
    <div className="dashboard-grid">
      <section className="card chart-card"><header><div><h3>Sales trend</h3><p>Revenue for the last 7 days</p></div><CustomSelect><option>Last 7 days</option></CustomSelect></header>
        <Suspense fallback={<div className="chart-loading">Loading chart…</div>}><SalesTrendChart data={chart}/></Suspense>
      </section>
      <section className="card"><header><div><h3>Order status</h3><p>Current fulfilment pipeline</p></div></header>
        <div className="status-list">{(data?.orderStatuses?.length?data.orderStatuses:[{status:'New',count:0},{status:'Processing',count:0},{status:'Completed',count:0}]).map(o=><div key={o.status}><span>{o.status}</span><strong>{o.count}</strong></div>)}</div>
      </section>
    </div>
    <section className="card dashboard-announcements"><header><div><h3>Company announcements</h3><p>Updates visible to everyone in the system</p></div><button className="secondary" onClick={()=>location.href='/announcements'}>Open announcements</button></header>
      {announcementError?<div className="alert">{announcementError}</div>:announcements.slice().reverse().slice(0,3).map(announcement=><article key={announcement.id}><strong>{announcement.title}</strong><p>{announcement.body}</p><small>{announcement.published_name||'Management'} · {new Date(announcement.published_at).toLocaleString()}</small></article>)}
      {!announcementError&&!announcements.length&&<p>No company announcements yet.</p>}
    </section>
  </>;
}

function Inventory(){
  const [rows,setRows]=useState([]);const [locations,setLocations]=useState([]);const [location,setLocation]=useState('');const [stockInLocation,setStockInLocation]=useState('');const [show,setShow]=useState(false);
  const [products,setProducts]=useState([]);const [form,setForm]=useState({items:[{productId:'',quantity:'',unit:'Pack'}],reference:'',notes:''});const [error,setError]=useState('');
  const [searchParams,setSearchParams]=useSearchParams();const search=searchParams.get('search')||'';
  const user=JSON.parse(localStorage.getItem('dreams_user')||'{}');
  const canStockIn=locations.length>0;
  const visibleRows=rows.filter(row=>`${row.name||''} ${row.code||''} ${row.location_name||''}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  function updateSearch(value){const next=new URLSearchParams(searchParams);if(value.trim())next.set('search',value);else next.delete('search');setSearchParams(next,{replace:true})}
  async function load(){const [i,l,p]=await Promise.all([api(location?'/inventory?locationId='+location:'/inventory'),api('/locations'),api('/products')]);setRows(i);setLocations(l);setProducts(p);}
  useEffect(()=>{load()},[location]);
  function openStockIn(){setStockInLocation(location||user.locationId||locations[0]?.id||'');setError('');setShow(true);}
  async function stockIn(e){e.preventDefault();setError('');try{await api('/inventory/stock-in',{method:'POST',body:JSON.stringify({locationId:stockInLocation,reference:form.reference,notes:form.notes,items:form.items.map(item=>({productId:item.productId,cartons:item.unit==='Carton'?Number(item.quantity):0,packs:item.unit==='Pack'?Number(item.quantity):0}))})});setShow(false);setForm({items:[{productId:'',quantity:'',unit:'Pack'}],reference:'',notes:''});await load();}catch(e){setError(e.message)}}
  return <>
    <PageHeader title="Inventory" subtitle="Receive stock as sealed cartons or loose packs. Each carton contains 24 packs." action={<button className="primary" disabled={!canStockIn} onClick={openStockIn}><Plus size={17}/>Stock in</button>}/>
    <div className="toolbar"><InlineSearch value={search} onChange={updateSearch} placeholder="Search products or locations…"/><CustomSelect aria-label="Filter inventory by location" value={location} onChange={e=>setLocation(e.target.value)}><option value="">All locations</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</CustomSelect><button className="secondary">Export</button></div>
    <section className="table-card"><table><thead><tr><th>Product</th><th>Location</th><th>Cartons (24 packs)</th><th>Loose packs</th><th>Total packs</th><th>Reserved packs</th><th>Reorder level</th><th>Status</th></tr></thead><tbody>{visibleRows.map(r=>{const quantity=Number(r.quantity||0);const available=quantity-Number(r.reserved_quantity||0);const cartons=Number(r.carton_quantity??Math.floor(quantity/24));const packs=Number(r.loose_pack_quantity??(quantity%24));return <tr key={r.location_id+r.product_id}><td><strong>{r.name}</strong><small>{r.code}</small></td><td>{r.location_name}</td><td>{cartons}<small>{cartons*24} packs</small></td><td>{packs}</td><td><strong>{quantity}</strong></td><td>{r.reserved_quantity}</td><td>{r.reorder_level}</td><td><span className={'badge '+(available<=r.reorder_level?'danger':'success')}>{available<=r.reorder_level?'Low':'Healthy'}</span></td></tr>})}</tbody></table>{!visibleRows.length&&<EmptyTable title={search?'No inventory matches this search':'No inventory records'}/>}</section>
    {show&&<Modal title="Record stock in" onClose={()=>setShow(false)}><form className="form-grid" onSubmit={stockIn}>
      {error&&<div className="alert span">{error}</div>}
      <label>Receiving location<CustomSelect required value={stockInLocation} onChange={e=>setStockInLocation(e.target.value)}><option value="">Select location</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</CustomSelect></label>
      <div className="span"><strong>Products received</strong>{form.items.map((item,index)=>{const quantity=Number(item.quantity||0);return <div className="order-item-row" key={index}><CustomSelect aria-label="Stock-in product" value={item.productId} onChange={e=>setForm(current=>({...current,items:current.items.map((part,i)=>i===index?{...part,productId:e.target.value}:part)}))} required><option value="">Select product / size</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</CustomSelect><CustomSelect aria-label="Stock unit" value={item.unit} onChange={e=>setForm(current=>({...current,items:current.items.map((part,i)=>i===index?{...part,unit:e.target.value,quantity:''}:part)}))}><option value="Carton">Cartons</option><option value="Pack">Packs</option></CustomSelect><input aria-label={`Quantity in ${item.unit.toLowerCase()}s received`} placeholder={item.unit==='Carton'?'Number of cartons':'Number of packs'} type="number" min="1" step="1" value={item.quantity} onChange={e=>setForm(current=>({...current,items:current.items.map((part,i)=>i===index?{...part,quantity:e.target.value}:part)}))} required/><span aria-live="polite">{item.unit==='Carton'?`${quantity} cartons · ${quantity*24} packs`:`${quantity} loose packs`}</span>{form.items.length>1&&<button type="button" className="secondary" onClick={()=>setForm(current=>({...current,items:current.items.filter((_,i)=>i!==index)}))}>Remove</button>}</div>})}<button type="button" className="secondary" onClick={()=>setForm(current=>({...current,items:[...current.items,{productId:'',quantity:'',unit:'Pack'}]}))}><Plus size={15}/>Add another product / size</button></div>
      <p className="span">Choose the unit for each product. Cartons are tracked separately from loose packs and contain 24 packs each.</p>
      <label>Reference<input value={form.reference} onChange={e=>setForm({...form,reference:e.target.value})}/></label>
      <label className="span">Notes<textarea value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label>
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">Save stock in</button></div>
    </form></Modal>}
  </>;
}

function POS(){
  const [products,setProducts]=useState([]);const [cartons,setCartons]=useState([]);const [locations,setLocations]=useState([]);const [customers,setCustomers]=useState([]);const [methods,setMethods]=useState([]);const [company,setCompany]=useState({});
  const [searchParams,setSearchParams]=useSearchParams();const productSearch=searchParams.get('search')||'';
  const [location,setLocation]=useState('');const [saleType,setSaleType]=useState('RETAIL');const [customer,setCustomer]=useState('');const [cart,setCart]=useState([]);const [method,setMethod]=useState('Cash');const [paid,setPaid]=useState('');const [discount,setDiscount]=useState('0');const [creditRemainder,setCreditRemainder]=useState(false);const [historicalDate,setHistoricalDate]=useState('');
  const [creditSales,setCreditSales]=useState([]);const [creditSale,setCreditSale]=useState(null);const [collection,setCollection]=useState({method:'Cash',amount:'',referenceCode:''});const [paymentReference,setPaymentReference]=useState('');
  const [message,setMessage]=useState('');const [isError,setIsError]=useState(false);const [receipt,setReceipt]=useState(null);const [paperWidth,setPaperWidth]=useState('80');const [saleSubmitting,setSaleSubmitting]=useState(false);const saleSubmission=useRef(false);
  const [currentUser,setCurrentUser]=useState(null);
  const office=locations.find(l=>String(l.code||'').toUpperCase()==='OFF'||String(l.name||'').trim().toLowerCase()==='office');
  const visibleProducts=products.filter(product=>`${product.name} ${product.code} ${product.size||''}`.toLocaleLowerCase().includes(productSearch.trim().toLocaleLowerCase()));
  const visibleCartons=cartons.filter(carton=>`${carton.name} ${carton.code}`.toLocaleLowerCase().includes(productSearch.trim().toLocaleLowerCase()));
  const isAdministrator=currentUser?.role==='System Administrator';
  const canSell=Boolean(office&&currentUser&&(isAdministrator||currentUser.locationId===office.id));
  const todayInNairobi=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const maxHistoricalDate=new Date(`${todayInNairobi}T12:00:00.000Z`);maxHistoricalDate.setUTCDate(maxHistoricalDate.getUTCDate()-1);
  const historicalDateLimit=maxHistoricalDate.toISOString().slice(0,10);
  useEffect(()=>{Promise.all([api('/products'),api('/cartons'),api('/locations?officeOnly=true'),api('/customers'),api('/payment-methods'),api('/company-profile'),api('/sales'),api('/me')]).then(([p,c,l,cs,pm,cp,sales,profile])=>{setProducts(p);setCartons(c);setLocations(l);setCustomers(cs);setMethods(pm);setCompany(cp);setLocation(l[0]?.id||'');setMethod(pm[0]?.name||'Cash');setCreditSales(sales.filter(s=>Number(s.balanceDue)>0));setCurrentUser(profile);}).catch(e=>{setIsError(true);setMessage(e.message)});},[]);
  function addProduct(p){setCart(current=>{const existing=current.find(item=>item.productId===p.id);if(existing)return current.map(item=>item===existing?{...item,quantity:item.quantity+1}:item);return [...current,{key:`${p.id}-${Date.now()}-${Math.random()}`,productId:p.id,cartonId:null,name:p.name,size:p.size||'',unit:'Pack',quantity:1,unitPrice:saleType==='RETAIL'?Number(p.retail_price):Number(p.wholesale_price)}]})}
  function addCarton(c){setCart(current=>{const existing=current.find(item=>item.cartonId===c.id);if(existing)return current.map(item=>item===existing?{...item,quantity:item.quantity+1}:item);return [...current,{key:`${c.id}-${Date.now()}-${Math.random()}`,productId:null,cartonId:c.id,name:c.name,size:'',unit:'Carton',quantity:1,unitPrice:Number(c.price)}]})}
  const subtotal=cart.reduce((s,i)=>s+Number(i.quantity)*Number(i.unitPrice),0);
  const total=Math.max(0,subtotal-Number(discount||0));
  const needsPaymentReference=['mpesa','banktransfer'].includes(method.toLowerCase().replace(/[^a-z0-9]/g,''))&&Number(paid||total)>0;
  function notify(text,error=false){setMessage(text);setIsError(error);}
  async function refreshSales(){const sales=await api('/sales');setCreditSales(sales.filter(s=>Number(s.balanceDue)>0));}
  async function collectCredit(e){e.preventDefault();if(!creditSale)return;try{await api(`/sales/${creditSale.id}/payments`,{method:'POST',body:JSON.stringify({method:collection.method,amount:Number(collection.amount),referenceCode:collection.referenceCode})});setCreditSale(null);notify('Outstanding balance collected.');await refreshSales();}catch(e){notify(e.message,true);}}
  async function complete(){
    if(saleSubmission.current)return;
    if(!canSell)return notify('Sales must be completed from the Office.',true);
    if(!cart.length||!location)return notify('Add items and select a location.',true);
    const received=method.toLowerCase()==='credit'?0:Number(paid||total);
    if(needsPaymentReference&&!paymentReference.trim())return notify(`${method} confirmation code is required.`,true);
    if(received<0||received>total)return notify('Amount received must be between zero and the sale total.',true);
    if(received<total&&!creditRemainder&&method.toLowerCase()!=='credit')return notify('Enable an authorized credit balance or record the full sale amount.',true);
    const payments=method.toLowerCase()==='credit'?[{method,amount:total}]:received>0?[{method,amount:received}]:[];
    if(method.toLowerCase()!=='credit'&&creditRemainder&&received<total)payments.push({method:'Credit',amount:total-received});
    saleSubmission.current=true;setSaleSubmitting(true);
    try{
      const data=await api('/sales',{method:'POST',body:JSON.stringify({locationId:location,customerId:customer||null,saleType,items:cart.map(i=>({productId:i.productId,cartonId:i.cartonId,quantity:Number(i.quantity)})),payments:payments.map(payment=>({...payment,referenceCode:payment.method===method?paymentReference.trim():''})),discount:Number(discount||0),...(historicalDate?{saleDate:historicalDate}:{})})});
      setReceipt({...data,companyProfile:company});setCart([]);setPaid('');setPaymentReference('');setDiscount('0');setCreditRemainder(false);setHistoricalDate('');notify(`Sale completed — ${data.receipt_number}`);await refreshSales();
    }catch(e){notify(e.message,true);}finally{saleSubmission.current=false;setSaleSubmitting(false);}
  }
  async function printReceipt(record){
    try{await api(`/receipts/${encodeURIComponent(record.id)}/print`,{method:'POST'});window.print();}
    catch(e){notify(e.message,true);}
  }
  return <div className="pos-layout">
    <section className="pos-products">
      <PageHeader title="Point of sale" subtitle="Sell packs or 24-pack cartons from Office stock."/>
      {!office&&<div className="alert">The Office location is not configured. Configure a location named Office or with the code OFF before selling.</div>}
      {office&&currentUser&&!canSell&&<div className="alert">Your account must be assigned to the Office to sell Office stock. A System Administrator can update your business location in Employees. Stock received into the Office is available for sale; a transfer is not needed.</div>}
      {message&&<div className={isError?'alert':'success-message'}>{message}</div>}
      {productSearch&&<div className="search-filter-notice">POS items matching “{productSearch}” <button type="button" className="text-button" onClick={()=>setSearchParams({}, {replace:true})}>Clear search</button></div>}
      <div className="pos-controls"><div className="pos-location"><span>Sales location</span><strong>{locations.find(item=>item.id===location)?.name||'Office location required'}</strong></div><div className="sale-type-switch" role="group" aria-label="Sale type"><span>Sale type</span><div><button type="button" aria-pressed={saleType==='RETAIL'} className={saleType==='RETAIL'?'active':''} onClick={()=>{setSaleType('RETAIL');setCart(items=>items.map(item=>{const product=products.find(p=>p.id===item.productId);return product?{...item,unitPrice:Number(product.retail_price)}:item}))}}>Retail</button><button type="button" aria-pressed={saleType==='WHOLESALE'} className={saleType==='WHOLESALE'?'active':''} onClick={()=>{setSaleType('WHOLESALE');setCart(items=>items.map(item=>{const product=products.find(p=>p.id===item.productId);return product?{...item,unitPrice:Number(product.wholesale_price)}:item}))}}>Wholesale</button></div></div></div>
      <h3>Packs</h3><div className="product-grid">{visibleProducts.map(p=><button disabled={!canSell} key={p.id} onClick={()=>addProduct(p)}><span className="product-icon">D</span><strong>{p.name}</strong><small>KSh {Number(saleType==='RETAIL'?p.retail_price:p.wholesale_price).toLocaleString()}</small></button>)}</div>
      <h3>Cartons</h3><div className="product-grid">{visibleCartons.map(c=><button disabled={!canSell} key={c.id} onClick={()=>addCarton(c)}><span className="product-icon carton">24</span><strong>{c.name}</strong><small>KSh {Number(c.price).toLocaleString()}</small></button>)}</div>
      {canSell&&creditSales.some(s=>s.locationId===location)&&<section className="table-card credit-history"><h3>Outstanding customer credit</h3><table><thead><tr><th>Receipt</th><th>Customer</th><th>Balance</th><th></th></tr></thead><tbody>{creditSales.filter(s=>s.locationId===location).map(s=><tr key={s.id}><td>{s.receipt_number}</td><td>{s.customer_name||'Customer'}</td><td>KSh {Number(s.balanceDue).toLocaleString()}</td><td><button className="secondary" onClick={()=>{setCreditSale(s);setCollection({method:methods.find(m=>m.name.toLowerCase()!=='credit')?.name||'Cash',amount:String(s.balanceDue),referenceCode:''})}}>Collect balance</button></td></tr>)}</tbody></table></section>}
    </section>
    <aside className="cart-panel"><h2>Current sale</h2><div className="cart-panel-content"><label className="customer-picker-label">Customer<SearchableSelect value={customer} options={[{value:'',label:'Walk-in customer'},...customers.map(item=>({value:item.id,label:item.name,detail:[item.shop_name||item.business_name,item.phone].filter(Boolean).join(' · ')}))]} onChange={setCustomer} placeholder="Search customers…" ariaLabel="Search and select a customer" disabled={!canSell} /></label>
      <div className="cart-items">{cart.map(i=><div key={i.key}><div><strong>{i.name}</strong><small>{i.size?`${i.size} · `:''}{i.unit}</small></div><input aria-label={`Quantity for ${i.name}`} type="number" min="1" value={i.quantity} onChange={e=>setCart(x=>x.map(v=>v.key===i.key?{...v,quantity:Number(e.target.value)}:v))}/><strong>KSh {(i.quantity*i.unitPrice).toLocaleString()}</strong><button aria-label={`Remove ${i.name}`} onClick={()=>setCart(x=>x.filter(v=>v.key!==i.key))}>×</button></div>)}</div>
      {!cart.length&&<div className="cart-empty">Select products to begin</div>}
      <div className="cart-summary"><div><span>Subtotal</span><strong>KSh {subtotal.toLocaleString()}</strong></div>
        {isAdministrator&&<label>Historical sale date (optional)<input type="date" max={historicalDateLimit} value={historicalDate} onChange={e=>setHistoricalDate(e.target.value)}/><small>Past sales are recorded for the selected date and do not change current inventory.</small></label>}
        <label>Discount<input type="number" min="0" max={subtotal} step="0.01" disabled={!canSell} value={discount} onChange={e=>setDiscount(e.target.value)}/></label><label>Payment method<CustomSelect disabled={!canSell} value={method} onChange={e=>{setMethod(e.target.value);setPaymentReference('')}}>{methods.map(m=><option key={m.id} value={m.name}>{m.name}</option>)}</CustomSelect></label><label>{method.toLowerCase()==='credit'?'Credit amount':'Amount received'}<input type="number" min="0" step="0.01" disabled={!canSell||method.toLowerCase()==='credit'} value={paid} onChange={e=>setPaid(e.target.value)} placeholder={String(total)}/></label>{needsPaymentReference&&<label>{method} confirmation code<input required value={paymentReference} onChange={e=>setPaymentReference(e.target.value)} placeholder="Enter transaction / confirmation code"/></label>}{method.toLowerCase()!=='credit'&&Number(paid||total)<total&&<label className="credit-option"><input type="checkbox" disabled={!canSell} checked={creditRemainder} onChange={e=>setCreditRemainder(e.target.checked)}/> Record remaining KSh {(total-Number(paid||0)).toLocaleString()} as authorized customer credit</label>}<div className="total"><span>Total</span><strong>KSh {total.toLocaleString()}</strong></div><small>Payment verification: manually recorded unless verified by an integration.</small><button className="primary full" disabled={!canSell||!cart.length||saleSubmitting||(needsPaymentReference&&!paymentReference.trim())} onClick={complete}>{saleSubmitting?'Saving sale…':'Complete sale'}</button></div></div>
    </aside>
    {receipt&&<Modal title={`Receipt ${receipt.receipt_number}`} onClose={()=>setReceipt(null)}><ReceiptSlip receipt={receipt} paperWidth={paperWidth} onPaperWidthChange={setPaperWidth} onPrint={()=>printReceipt(receipt)}/></Modal>}
    {creditSale&&<Modal title={`Collect credit balance · ${creditSale.receipt_number}`} onClose={()=>setCreditSale(null)}><form className="form-grid" onSubmit={collectCredit}><label>Payment method<CustomSelect value={collection.method} onChange={e=>setCollection({...collection,method:e.target.value,referenceCode:''})}>{methods.filter(m=>m.name.toLowerCase()!=='credit').map(m=><option key={m.id}>{m.name}</option>)}</CustomSelect></label><label>Amount<input required type="number" min="0.01" max={Number(creditSale.balanceDue)} step="0.01" value={collection.amount} onChange={e=>setCollection({...collection,amount:e.target.value})}/></label>{['mpesa','banktransfer'].includes(collection.method.toLowerCase().replace(/[^a-z0-9]/g,''))&&<label>{collection.method} confirmation code<input required value={collection.referenceCode} onChange={e=>setCollection({...collection,referenceCode:e.target.value})}/></label>}<p className="span">Collection is manually recorded against the sale.</p><div className="form-actions span"><button type="button" className="secondary" onClick={()=>setCreditSale(null)}>Cancel</button><button className="primary">Record collection</button></div></form></Modal>}
  </div>;
}

function Transfers(){
  const [rows,setRows]=useState([]);const [locations,setLocations]=useState([]);const [products,setProducts]=useState([]);const [show,setShow]=useState(false);const [error,setError]=useState('');
  const [form,setForm]=useState({from:'',to:'',items:[{productId:'',unit:'Pack',quantity:'1'}]});
  const [receivingTransfer,setReceivingTransfer]=useState(null);const [receivedByName,setReceivedByName]=useState('');
  const user=JSON.parse(localStorage.getItem('dreams_user')||'{}');
  async function load(){try{const [t,l,p]=await Promise.all([api('/transfers'),api('/locations?includeOffice=true'),api('/products')]);setRows(t);setLocations(l);setProducts(p);}catch(e){setError(e.message)}}
  useEffect(()=>{load()},[]);
  async function submit(e){e.preventDefault();setError('');try{await api('/transfers',{method:'POST',body:JSON.stringify({fromLocationId:form.from,toLocationId:form.to,items:form.items.map(item=>({...item,quantity:Number(item.quantity)}))})});setShow(false);setForm({from:'',to:'',items:[{productId:'',unit:'Pack',quantity:'1'}]});await load();}catch(e){setError(e.message)}}
  function openReceive(transfer){setReceivingTransfer(transfer);setReceivedByName(user.name||'');}
  async function receive(e){e.preventDefault();if(!receivingTransfer)return;setError('');try{await api('/transfers/'+receivingTransfer.id+'/receive',{method:'PATCH',body:JSON.stringify({receivedByName:receivedByName.trim()})});setReceivingTransfer(null);await load();}catch(e){setError(e.message)}}
  function addItem(){setForm(current=>({...current,items:[...current.items,{productId:'',unit:'Pack',quantity:'1'}]}))}
  function updateItem(index,changes){setForm(current=>({...current,items:current.items.map((item,itemIndex)=>itemIndex===index?{...item,...changes}:item)}))}
  return <>
    <PageHeader title="Stock transfers" subtitle="Move stock through the Office before dispatch." action={<button className="primary" onClick={()=>setShow(true)}><Plus size={17}/>New transfer</button>}/>
    {error&&<div className="alert">{error}</div>}
    <section className="table-card"><table><thead><tr><th>Reference / items</th><th>From</th><th>To</th><th>Sent by / at</th><th>Received by</th><th>Confirmed by / at</th><th>Status</th><th></th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><strong>{r.reference}</strong>{(r.items||[]).map((item,index)=><small key={index}>{products.find(p=>p.id===item.productId)?.name||item.productId} · {item.unitQuantity??item.quantity} {item.unit||'Pack'}{item.unit==='Carton'?' (24 packs each)':''}</small>)}</td><td>{r.from_name}</td><td>{r.to_name}</td><td>{r.sentByName||r.createdByName||'—'}<small>{r.sentAt?new Date(r.sentAt).toLocaleString():new Date(r.created_at).toLocaleString()}</small></td><td>{r.receivedByName||'—'}</td><td>{r.confirmedByName||'—'}<small>{r.receivedAt||r.confirmedAt?new Date(r.receivedAt||r.confirmedAt).toLocaleString():'—'}</small></td><td><span className="badge">{r.status}</span></td><td>{r.status!=='Received'&&(user.role==='System Administrator'||!user.locationId||user.locationId===r.toLocationId)&&<button className="secondary" onClick={()=>openReceive(r)}>Confirm receipt</button>}</td></tr>)}</tbody></table>{!rows.length&&<EmptyTable/>}</section>
    {show&&<Modal title="Create stock transfer" onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}>
      <label>Sending location<CustomSelect required value={form.from} onChange={e=>setForm({...form,from:e.target.value})}><option value="">Select</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</CustomSelect></label>
      <label>Receiving location<CustomSelect required value={form.to} onChange={e=>setForm({...form,to:e.target.value})}><option value="">Select</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</CustomSelect></label>
      <div className="span"><strong>Products to transfer</strong>{form.items.map((item,index)=><div className="order-item-row" key={index}><CustomSelect required aria-label="Transfer product" value={item.productId} onChange={e=>updateItem(index,{productId:e.target.value})}><option value="">Select product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</CustomSelect><CustomSelect aria-label="Transfer unit" value={item.unit} onChange={e=>updateItem(index,{unit:e.target.value})}><option value="Pack">Pack</option><option value="Carton">Carton (24 packs)</option></CustomSelect><input aria-label="Transfer quantity" required type="number" min="1" step="1" value={item.quantity} onChange={e=>updateItem(index,{quantity:e.target.value})}/>{form.items.length>1&&<button type="button" className="secondary" onClick={()=>setForm(current=>({...current,items:current.items.filter((_,itemIndex)=>itemIndex!==index)}))}>Remove</button>}</div>)}<button type="button" className="secondary" onClick={addItem}><Plus size={15}/>Add product</button></div>
      <p className="span">Cartons are converted to 24 packs per carton. Every transfer must start or end at the Office.</p>
      {error&&<div className="alert span">{error}</div>}
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">Create transfer</button></div>
    </form></Modal>}
    {receivingTransfer&&<Modal title={`Confirm receipt · ${receivingTransfer.reference}`} onClose={()=>setReceivingTransfer(null)}><form className="form-grid" onSubmit={receive}>
      <label className="span">Received by<input required value={receivedByName} onChange={e=>setReceivedByName(e.target.value)}/></label>
      <p className="span">Confirmation will be recorded under {user.name||'your signed-in account'} with the current date and time.</p>
      {error&&<div className="alert span">{error}</div>}
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setReceivingTransfer(null)}>Cancel</button><button className="primary">Save receipt confirmation</button></div>
    </form></Modal>}
  </>;
}

function Orders(){
  const [rows,setRows]=useState([]);const [locations,setLocations]=useState([]);const [customers,setCustomers]=useState([]);const [products,setProducts]=useState([]);const [cartons,setCartons]=useState([]);const [employees,setEmployees]=useState([]);const [methods,setMethods]=useState([]);
  const [show,setShow]=useState(false);const [editing,setEditing]=useState(null);const [showArchived,setShowArchived]=useState(false);const [payOrder,setPayOrder]=useState(null);const [error,setError]=useState('');const [orderSubmitting,setOrderSubmitting]=useState(false);const orderSubmission=useRef(false);
  const [form,setForm]=useState({customerId:'',locationId:'',source:'WhatsApp',otherSource:'',saleType:'RETAIL',discount:'0',deliveryCharge:'0',deliveryDetails:'',notes:'',assignedEmployeeId:'',reserveStock:false,items:[]});
  const [selectedItem,setSelectedItem]=useState('');const [payment,setPayment]=useState({method:'Cash',amount:'',referenceCode:''});
  const [searchParams,setSearchParams]=useSearchParams();const search=searchParams.get('search')||'';
  const currentUser=JSON.parse(localStorage.getItem('dreams_user')||'{}');
  const visibleRows=rows.filter(row=>[row.order_number,row.customer_name,row.customer_phone,row.source,row.status].join(' ').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  function updateSearch(value){const next=new URLSearchParams(searchParams);if(value.trim())next.set('search',value);else next.delete('search');setSearchParams(next,{replace:true})}
  async function load(){const [o,l,c,p,ca,u,pm]=await Promise.all([api(`/orders${showArchived?'?includeArchived=true':''}`),api('/locations'),api('/customers'),api('/products'),api('/cartons'),api('/users'),api('/payment-methods')]);const activeLocations=l.filter(location=>location.active!==false);setRows(o);setLocations(activeLocations);setCustomers(c);setProducts(p);setCartons(ca);setEmployees(u);setMethods(pm);if(!form.locationId)setForm(f=>({...f,locationId:activeLocations[0]?.id||''}));if(!form.assignedEmployeeId)setForm(f=>({...f,assignedEmployeeId:currentUser.id||''}));if(pm.length&&!pm.some(m=>m.name===payment.method))setPayment(v=>({...v,method:pm[0].name}));}
  const canCreateOrders=locations.length>0;
  useEffect(()=>{load().catch(e=>setError(e.message))},[showArchived]);
  function addOrderItem(){if(!selectedItem)return;const [kind,itemId]=selectedItem.split(':');const item=kind==='carton'?cartons.find(c=>c.id===itemId):products.find(p=>p.id===itemId);if(!item)return;setForm(f=>{const existing=f.items.find(line=>kind==='carton'?line.cartonId===itemId:line.productId===itemId);if(existing)return {...f,items:f.items.map(line=>line===existing?{...line,quantity:Number(line.quantity)+1}:line)};return {...f,items:[...f.items,{key:`${itemId}-${Date.now()}`,productId:kind==='product'?itemId:null,cartonId:kind==='carton'?itemId:null,name:item.name,unit:kind==='carton'?'Carton':'Pack',quantity:1,unitPrice:kind==='carton'?Number(item.price):Number(f.saleType==='WHOLESALE'?item.wholesale_price:item.retail_price)}]}});setSelectedItem('');}
  const subtotal=form.items.reduce((sum,i)=>sum+Number(i.quantity)*Number(i.unitPrice),0);
  const total=Math.max(0,subtotal-Number(form.discount||0)+Number(form.deliveryCharge||0));
  function openOrderEditor(order){setEditing(order);setForm({customerId:order.customerId||'',locationId:order.locationId,source:order.source||'WhatsApp',otherSource:'',saleType:order.saleType||'RETAIL',discount:String(order.discount||0),deliveryCharge:String(order.deliveryCharge||0),deliveryDetails:order.deliveryDetails||'',notes:order.notes||'',assignedEmployeeId:order.assignedEmployeeId||'',reserveStock:false,items:(order.items||[]).map((item,index)=>({...item,key:`${order.id}-${index}`}))});setError('');setShow(true)}
  async function submit(e){e.preventDefault();if(orderSubmission.current)return;setError('');orderSubmission.current=true;setOrderSubmitting(true);try{const source=form.source==='Other authorized channel'?form.otherSource.trim()||form.source:form.source;await api(editing?`/orders/${editing.id}`:'/orders',{method:editing?'PATCH':'POST',body:JSON.stringify({...form,source,discount:Number(form.discount),deliveryCharge:Number(form.deliveryCharge),items:form.items.map(({productId,cartonId,quantity})=>({productId,cartonId,quantity:Number(quantity)}))})});setShow(false);setEditing(null);setForm(f=>({...f,items:[]}));await load();}catch(e){setError(e.message)}finally{orderSubmission.current=false;setOrderSubmitting(false)}}
  async function toggleArchive(order){const archived=!order.archivedAt;if(archived&&!confirm(`Archive ${order.order_number}? Its payment history and any balance will be retained.`))return;try{await setArchived('order',order.id,archived);await load()}catch(e){setError(e.message)}}
  async function updateStatus(order,status){setError('');try{await api(`/orders/${order.id}/status`,{method:'PATCH',body:JSON.stringify({status})});await load();}catch(e){setError(e.message);await load();}}
  async function addPayment(e){e.preventDefault();if(!payOrder)return;setError('');try{await api(`/orders/${payOrder.id}/payments`,{method:'POST',body:JSON.stringify({method:payment.method,amount:Number(payment.amount),referenceCode:payment.referenceCode})});setPayOrder(null);setPayment({method:methods[0]?.name||'Cash',amount:'',referenceCode:''});await load();}catch(e){setError(e.message)}}
  async function recordPayment(order){setPayOrder(order);setPayment({method:methods[0]?.name||'Cash',amount:String(Math.max(0,Number(order.total)-Number(order.amount_paid||0))),referenceCode:''})}
  const statusOptions=['New','Pending confirmation','Confirmed','Awaiting payment','Partially paid','Paid','Processing','Ready for collection','Ready for dispatch','Dispatched','Delivered','Completed','Cancelled'];
  return <>
    <PageHeader title="Orders" subtitle="Manage customer orders from enquiry through payment and fulfilment." action={<button className="primary" disabled={!canCreateOrders} onClick={()=>{setEditing(null);setForm({...form,items:[]});setShow(true)}}><Plus size={17}/>New order</button>}/>
    {!canCreateOrders&&<div className="alert">No active fulfilment locations are available to your account.</div>}
    {error&&<div className="alert">{error}</div>}
    <ArchiveToggle showArchived={showArchived} onChange={setShowArchived}/>
    <InlineSearch value={search} onChange={updateSearch} placeholder="Search order number, customer, or status…"/>
    <section className="table-card"><table><thead><tr><th>Order / products</th><th>Customer & source</th><th>Fulfilment</th><th>Payment</th><th>Status</th><th>Total</th><th>Actions</th></tr></thead><tbody>{visibleRows.map(r=><tr key={r.id}><td><strong>{r.order_number}</strong>{r.archivedAt&&<small>Archived</small>}<details><summary>{r.items?.length||0} line items</summary>{(r.items||[]).map((i,n)=><div key={n}>{i.name} · {i.unit||'Pack'} × {i.quantity}</div>)}{r.transactionHistory?.map(t=><small key={t.id}>{new Date(t.createdAt).toLocaleString()} · {t.action}</small>)}</details></td><td>{r.customer_name||'Walk-in'}<small>{r.source}</small></td><td>{r.location_name}<small>{r.deliveryDetails||'Collection'}</small><small>Assigned: {r.assigned_employee_name||'—'}</small></td><td>{r.payment_status}<small>Paid KSh {Number(r.amount_paid||0).toLocaleString()}</small>{(r.payments||[]).map((p,index)=><small key={p.id||index}>{p.method}: KSh {Number(p.amount).toLocaleString()}{p.referenceCode?` · Ref: ${p.referenceCode}`:''}</small>)}</td><td><CustomSelect aria-label={`Status for ${r.order_number}`} value={r.status} disabled={r.archivedAt||['Cancelled','Completed'].includes(r.status)} onChange={e=>updateStatus(r,e.target.value)}>{statusOptions.map(s=><option key={s}>{s}</option>)}</CustomSelect></td><td>KSh {Number(r.total).toLocaleString()}</td><td className="record-actions">{!r.archivedAt&&r.status==='New'&&Number(r.amount_paid||0)===0&&r.reservationStatus!=='Reserved'&&<button className="secondary" onClick={()=>openOrderEditor(r)}><Edit3 size={15}/>Edit</button>}{!r.archivedAt&&Number(r.total)>Number(r.amount_paid||0)&&r.status!=='Cancelled'&&<button className="secondary" onClick={()=>recordPayment(r)}>Add payment</button>}<button className="secondary" onClick={()=>toggleArchive(r)}>{r.archivedAt?'Restore':'Archive'}</button></td></tr>)}</tbody></table>{!visibleRows.length&&<EmptyTable title={search?'No orders match this search':showArchived?'No archived orders':'No orders found'}/>}</section>
    {show&&<Modal title={editing?`Edit order · ${editing.order_number}`:'Create customer order'} onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}><label>Customer<SearchableSelect value={form.customerId} options={[{value:'',label:'Walk-in'},...customers.map(item=>({value:item.id,label:item.name,detail:[item.shop_name||item.business_name,item.phone].filter(Boolean).join(' · ')}))]} onChange={value=>setForm({...form,customerId:value})} placeholder="Search customers…" ariaLabel="Search and select an order customer"/></label><label>Order source<CustomSelect value={form.source} onChange={e=>setForm({...form,source:e.target.value})}>{['Physical office sales','WhatsApp','Website','Phone calls','Social media','Wholesale enquiries','Other authorized channel'].map(v=><option key={v}>{v}</option>)}</CustomSelect></label>{form.source==='Other authorized channel'&&<label>Channel description<input required value={form.otherSource} onChange={e=>setForm({...form,otherSource:e.target.value})}/></label>}<label>Fulfilment location<CustomSelect required value={form.locationId} onChange={e=>setForm({...form,locationId:e.target.value})}><option value="">Select</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</CustomSelect></label><label>Assigned employee<CustomSelect value={form.assignedEmployeeId} onChange={e=>setForm({...form,assignedEmployeeId:e.target.value})}>{employees.filter(u=>u.active!==false&&!u.archivedAt).map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</CustomSelect></label><label>Selling type<CustomSelect value={form.saleType} onChange={e=>{const type=e.target.value;setForm(f=>({...f,saleType:type,items:f.items.map(i=>{const p=products.find(product=>product.id===i.productId);return p?{...i,unitPrice:Number(type==='WHOLESALE'?p.wholesale_price:p.retail_price)}:i})}))}}><option value="RETAIL">Retail</option><option value="WHOLESALE">Wholesale</option></CustomSelect></label><div className="order-items span"><label>Add product or selling unit<CustomSelect value={selectedItem} onChange={e=>setSelectedItem(e.target.value)}><option value="">Select an item</option><optgroup label="Packs">{products.map(p=><option key={p.id} value={`product:${p.id}`}>{p.name}</option>)}</optgroup><optgroup label="Cartons">{cartons.map(c=><option key={c.id} value={`carton:${c.id}`}>{c.name} (24 packs)</option>)}</optgroup></CustomSelect></label><button type="button" className="secondary" onClick={addOrderItem}>Add item</button>{form.items.map(i=><div className="order-item-row" key={i.key}><span>{i.name} · {i.unit} · KSh {Number(i.unitPrice).toLocaleString()}</span><input aria-label={`Quantity for ${i.name}`} type="number" min="1" value={i.quantity} onChange={e=>setForm(f=>({...f,items:f.items.map(v=>v.key===i.key?{...v,quantity:Number(e.target.value)}:v)}))}/><button type="button" className="secondary" onClick={()=>setForm(f=>({...f,items:f.items.filter(v=>v.key!==i.key)}))}>Remove</button></div>)}</div><label>Discount<input type="number" min="0" step="0.01" value={form.discount} onChange={e=>setForm({...form,discount:e.target.value})}/></label><label>Delivery charges<input type="number" min="0" step="0.01" value={form.deliveryCharge} onChange={e=>setForm({...form,deliveryCharge:e.target.value})}/></label><label className="span">Delivery details<input value={form.deliveryDetails} onChange={e=>setForm({...form,deliveryDetails:e.target.value})} placeholder="Recipient, address and contact"/></label><label className="span">Order notes<textarea value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label>{!editing&&<label className="span"><input type="checkbox" checked={form.reserveStock} onChange={e=>setForm({...form,reserveStock:e.target.checked})}/> Reserve stock when order is confirmed</label>}<p className="span">Unpaid orders can be fulfilled only for an active registered customer and within their credit limit. Add cartons and packs as separate order lines when needed.</p><div className="span order-total"><span>Order total (including delivery)</span><strong>KSh {total.toLocaleString()}</strong></div><div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary" disabled={!canCreateOrders||!form.items.length||orderSubmitting}>{orderSubmitting?'Saving order…':editing?'Save order':'Create order'}</button></div></form></Modal>}
    {payOrder&&<Modal title={`Record payment · ${payOrder.order_number}`} onClose={()=>setPayOrder(null)}><form className="form-grid" onSubmit={addPayment}><label>Payment method<CustomSelect value={payment.method} onChange={e=>setPayment({...payment,method:e.target.value,referenceCode:''})}>{methods.filter(m=>m.name.toLowerCase()!=='credit').map(m=><option key={m.id}>{m.name}</option>)}</CustomSelect></label><label>Amount<input required type="number" min="0.01" max={Number(payOrder.total)-Number(payOrder.amount_paid||0)} step="0.01" value={payment.amount} onChange={e=>setPayment({...payment,amount:e.target.value})}/></label>{['mpesa','banktransfer'].includes(payment.method.toLowerCase().replace(/[^a-z0-9]/g,''))&&<label>{payment.method} confirmation code<input required value={payment.referenceCode} onChange={e=>setPayment({...payment,referenceCode:e.target.value})}/></label>}<p className="span">Payment is recorded manually. It is not marked independently verified without a payment integration.</p><div className="form-actions span"><button type="button" className="secondary" onClick={()=>setPayOrder(null)}>Cancel</button><button className="primary">Record payment</button></div></form></Modal>}
  </>;
}

function Customers(){
  const [rows,setRows]=useState([]);const [show,setShow]=useState(false);const [editing,setEditing]=useState(null);const [showArchived,setShowArchived]=useState(false);
  const [form,setForm]=useState({name:'',businessName:'',shopName:'',contactPersonName:'',phone:'',email:'',address:'',category:'Individual retail customer',creditLimit:''});
  const [error,setError]=useState('');const [notice,setNotice]=useState('');const [importing,setImporting]=useState(false);
  const [searchParams,setSearchParams]=useSearchParams();const search=searchParams.get('search')||'';
  const user=JSON.parse(localStorage.getItem('dreams_user')||'{}');
  const visibleRows=rows.filter(row=>[row.name,row.customer_number,row.phone,row.email,row.shop_name,row.business_name,row.contact_person_name].join(' ').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  function updateSearch(value){const next=new URLSearchParams(searchParams);if(value.trim())next.set('search',value);else next.delete('search');setSearchParams(next,{replace:true})}
  function load(){api(`/customers${showArchived?'?includeArchived=true':''}`).then(setRows).catch(e=>setError(e.message))}useEffect(()=>{load()},[showArchived]);
  function openEditor(customer=null){setEditing(customer);setForm(customer?{name:customer.name,businessName:customer.business_name||'',shopName:customer.shop_name||customer.business_name||'',contactPersonName:customer.contact_person_name||'',phone:customer.phone||'',email:customer.email||'',address:customer.address||'',category:customer.category||'Individual retail customer',creditLimit:String(customer.credit_limit||0)}:{name:'',businessName:'',shopName:'',contactPersonName:'',phone:'',email:'',address:'',category:'Individual retail customer',creditLimit:''});setError('');setShow(true)}
  async function submit(e){e.preventDefault();setError('');try{await api(editing?`/customers/${editing.id}`:'/customers',{method:editing?'PATCH':'POST',body:JSON.stringify({...form,creditLimit:Number(form.creditLimit||0)})});setShow(false);setEditing(null);load()}catch(e){setError(e.message)}}
  async function toggleArchive(customer){const archived=!customer.archivedAt;if(archived&&!confirm(`Archive customer "${customer.name}"? Existing sales and balances will be retained.`))return;try{await setArchived('customer',customer.id,archived);setNotice(archived?'Customer archived.':'Customer restored.');setError('');load()}catch(e){setError(e.message)}}
  async function importCsv(event){
    const file=event.target.files?.[0];event.target.value='';
    if(!file)return;
    setError('');setNotice('');setImporting(true);
    try{
      const result=await api('/customers/import',{method:'POST',body:JSON.stringify({csv:await file.text()})});
      setNotice(`Imported ${result.salesImported} historical sales and created ${result.customersCreated} customers. ${result.salesSkipped} previously imported rows were skipped.`);
      await load();
    }catch(e){setError(e.message)}finally{setImporting(false)}
  }
  function downloadTemplate(){
    const content='Customer Name,Location,Mobile Number,Shop,Contact Person Name,Quantity(Products Purchased),Amount(Total Cost),Amount Paid,Balance,Payment Date\r\n';
    const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='legacy-customer-sales-template.csv';link.click();URL.revokeObjectURL(url);
  }
  return <>
    <PageHeader title="Customers" subtitle="Central customer, credit and purchase records." action={<div style={{display:'flex',gap:'.5rem',flexWrap:'wrap'}}>{user.role==='System Administrator'&&<><button type="button" className="secondary" onClick={downloadTemplate}>CSV template</button><label className="secondary upload-btn">{importing?'Importing…':'Import legacy CSV'}<input type="file" accept=".csv,text/csv" disabled={importing} onChange={importCsv}/></label></>}<button className="primary" onClick={()=>openEditor()}><Plus size={17}/>Add customer</button></div>}/>
    {error&&<div className="alert" role="alert">{error}</div>}{notice&&<div className="success-message" role="status">{notice}</div>}
    {user.role==='System Administrator'&&<p>Import the spreadsheet as CSV. Use one row per sale; its Location is saved on the customer, while the historical sale is assigned to Office. Imports do not adjust current stock. Product details and original payment methods are not in the spreadsheet, so imported receipts identify them as unavailable / unspecified.</p>}
    <ArchiveToggle showArchived={showArchived} onChange={setShowArchived}/>
    <InlineSearch value={search} onChange={updateSearch} placeholder="Search name, phone, shop, or customer number…"/>
    <section className="table-card"><table><thead><tr><th>Customer</th><th>Phone</th><th>Location</th><th>Shop / contact person</th><th>Category</th><th>Credit limit</th><th>Status</th><th>Actions</th></tr></thead><tbody>{visibleRows.map(r=><tr key={r.id}><td><strong>{r.name}</strong><small>{r.business_name||r.customer_number}</small></td><td>{r.phone||'—'}</td><td>{r.address||'—'}</td><td>{r.shop_name||r.business_name||'—'}<small>{r.contact_person_name||'—'}</small></td><td>{r.category}</td><td>KSh {Number(r.credit_limit).toLocaleString()}</td><td><span className={`badge ${r.archivedAt?'danger':'success'}`}>{r.archivedAt?'Archived':'Active'}</span></td><td className="record-actions"><button className="secondary" onClick={()=>openEditor(r)}><Edit3 size={15}/>Edit</button><button className="secondary" onClick={()=>toggleArchive(r)}>{r.archivedAt?'Restore':'Archive'}</button></td></tr>)}</tbody></table>{!visibleRows.length&&<EmptyTable title={search?'No customers match this search':showArchived?'No archived customers':'No customers found'}/>}</section>
    {show&&<Modal title={editing?'Edit customer':'Add customer'} onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}>{error&&<div className="alert span">{error}</div>}<label>Name<input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><label>Shop / business name<input value={form.shopName} onChange={e=>setForm({...form,shopName:e.target.value,businessName:e.target.value})}/></label><label>Contact person name<input value={form.contactPersonName} onChange={e=>setForm({...form,contactPersonName:e.target.value})}/></label><label>Mobile number<input value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></label><label>Location<input value={form.address} onChange={e=>setForm({...form,address:e.target.value})}/></label><label>Email<input type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></label><label>Category<CustomSelect value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{['Individual retail customer','Wholesale customer','Pharmacy','Supermarket','Retail shop','Distributor','Institution'].map(v=><option key={v}>{v}</option>)}</CustomSelect></label><label>Credit limit<input type="number" min="0" step="0.01" value={form.creditLimit} onChange={e=>setForm({...form,creditLimit:e.target.value})}/></label><div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">{editing?'Save changes':'Save customer'}</button></div></form></Modal>}
  </>;
}

function Finance(){
  const [rows,setRows]=useState([]);const [show,setShow]=useState(false);const [editing,setEditing]=useState(null);const [showArchived,setShowArchived]=useState(false);const [message,setMessage]=useState('');const [isError,setIsError]=useState(false);const [form,setForm]=useState({category:'Operations',amount:'',description:''});
  function load(){api(`/expenses${showArchived?'?includeArchived=true':''}`).then(setRows).catch(e=>{setMessage(e.message);setIsError(true)})}useEffect(()=>{load()},[showArchived]);
  function openEditor(expense=null){setEditing(expense);setForm(expense?{category:expense.category,amount:String(expense.amount),description:expense.description||''}:{category:'Operations',amount:'',description:''});setShow(true)}
  async function submit(e){e.preventDefault();setMessage('');try{await api(editing?`/expenses/${editing.id}`:'/expenses',{method:editing?'PATCH':'POST',body:JSON.stringify({...form,amount:Number(form.amount)})});setShow(false);setEditing(null);setMessage(editing?'Expense updated.':'Expense recorded.');setIsError(false);await load()}catch(error){setMessage(error.message);setIsError(true)}}
  async function toggleArchive(expense){const archived=!expense.archivedAt;if(archived&&!confirm(`Archive expense "${expense.reference}"?`))return;try{await setArchived('expense',expense.id,archived);setMessage(archived?'Expense archived.':'Expense restored.');setIsError(false);await load()}catch(error){setMessage(error.message);setIsError(true)}}
  const total=rows.filter(row=>!row.archivedAt).reduce((s,r)=>s+Number(r.amount),0);
  return <>
    <PageHeader title="Finance" subtitle="Track expenses, collections and operational costs." action={<button className="primary" onClick={()=>openEditor()}><Plus size={17}/>Record expense</button>}/>
    {message&&<div className={isError?'alert':'success-message'} role="status">{message}</div>}
    <ArchiveToggle showArchived={showArchived} onChange={setShowArchived}/>
    <div className="kpis"><article><span>Recorded expenses</span><strong>KSh {total.toLocaleString()}</strong></article><article><span>Pending approvals</span><strong>{rows.filter(r=>r.status==='Pending').length}</strong></article></div>
    <section className="table-card"><table><thead><tr><th>Reference</th><th>Category</th><th>Description</th><th>Amount</th><th>Status</th><th>Date</th><th>Actions</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><strong>{r.reference}</strong>{r.archivedAt&&<small>Archived</small>}</td><td>{r.category}</td><td>{r.description||'—'}</td><td>KSh {Number(r.amount).toLocaleString()}</td><td><span className="badge">{r.status}</span></td><td>{new Date(r.expense_date).toLocaleDateString()}</td><td className="record-actions">{r.status==='Pending'&&!r.archivedAt&&<button className="secondary" onClick={()=>openEditor(r)}><Edit3 size={15}/>Edit</button>}<button className="secondary" onClick={()=>toggleArchive(r)}>{r.archivedAt?'Restore':'Archive'}</button></td></tr>)}</tbody></table>{!rows.length&&<EmptyTable title={showArchived?'No archived expenses':'No expenses recorded'}/>}</section>
    {show&&<Modal title={editing?'Edit expense':'Record expense'} onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}><label>Category<CustomSelect value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{['Operations','Transport','Utilities','Marketing','Office','Repairs','Other'].map(v=><option key={v}>{v}</option>)}</CustomSelect></label><label>Amount<input required type="number" min="1" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})}/></label><label className="span">Description<textarea value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label><div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">Save expense</button></div></form></Modal>}
  </>;
}

function Accounting(){
  const today=new Date();
  const dateValue=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const [period,setPeriod]=useState({from:dateValue(new Date(today.getFullYear(),today.getMonth(),1)),to:dateValue(today)});
  const [data,setData]=useState(null);const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    const query=new URLSearchParams(period);
    api(`/accounting?${query.toString()}`).then(value=>{if(active){setData(value);setError('')}}).catch(e=>{if(active)setError(e.message)});
    return()=>{active=false};
  },[period.from,period.to]);
  const money=value=>`KSh ${Number(value||0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  return <>
    <PageHeader title="Accounting overview" subtitle="Current stock valuation and financial activity for the selected period."/>
    <section className="accounting-filters">
      <label>From<input type="date" value={period.from} max={period.to} onChange={e=>setPeriod(current=>({...current,from:e.target.value}))}/></label>
      <label>To<input type="date" value={period.to} min={period.from} onChange={e=>setPeriod(current=>({...current,to:e.target.value}))}/></label>
      <span>Stock values use current product prices. Revenue and collections use transaction dates.</span>
    </section>
    {error&&<div className="alert" role="alert">{error}</div>}
    {!data?<div className="empty">Loading accounting data…</div>:<>
      <div className="kpis accounting-kpis">
        <article><span>Cartons in stock</span><strong>{Number(data.stock.cartons||0).toLocaleString()}</strong><small>Current stock across accessible locations</small></article>
        <article><span>Total packs in stock</span><strong>{Number(data.stock.packs||0).toLocaleString()}</strong><small>Includes packs within cartons</small></article>
        <article><span>Estimated retail stock value</span><strong>{money(data.stock.retailValue)}</strong><small>At current retail prices</small></article>
        <article><span>Estimated wholesale stock value</span><strong>{money(data.stock.wholesaleValue)}</strong><small>At current wholesale prices</small></article>
        <article><span>Sales revenue</span><strong>{money(data.sales.revenue)}</strong><small>{Number(data.sales.transactions||0).toLocaleString()} completed sales and orders</small></article>
        <article><span>Payments collected</span><strong>{money(data.payments.collected)}</strong><small>Payments recorded in this period</small></article>
        <article><span>Refunds issued</span><strong>{money(data.payments.refunds)}</strong><small>Processed refunds in this period</small></article>
        <article><span>Accounts receivable</span><strong>{money(data.receivables.total)}</strong><small>Outstanding customer and order balances</small></article>
      </div>
      <div className="dashboard-grid accounting-lower">
        <section className="card chart-card"><header><div><h3>Sales revenue trend</h3><p>Completed sales and orders by transaction date</p></div></header>
          {data.dailySales.length?<Suspense fallback={<div className="chart-loading">Loading chart…</div>}><SalesTrendChart data={data.dailySales} xDataKey="date" yDataKey="amount" seriesName="Revenue" valueFormatter={value=>money(value)}/></Suspense>:<EmptyTable title="No completed sales in this period"/>}
        </section>
        <section className="card accounting-breakdown"><header><div><h3>Receivables breakdown</h3><p>Current unpaid balances</p></div></header>
          <div><span>POS sales outstanding</span><strong>{money(data.receivables.sales)}</strong></div>
          <div><span>Orders outstanding</span><strong>{money(data.receivables.orders)}</strong></div>
          <div><span>Net cash collected</span><strong>{money(data.payments.netCollected)}</strong></div>
        </section>
      </div>
    </>}
  </>;
}

function Tasks(){
  const [rows,setRows]=useState([]);const [users,setUsers]=useState([]);const [show,setShow]=useState(false);const [editing,setEditing]=useState(null);const [showArchived,setShowArchived]=useState(false);
  const [form,setForm]=useState({title:'',description:'',assignedTo:'',priority:'Medium',deadline:'',publishAnnouncement:true,sendEmail:false});
  const [message,setMessage]=useState('');const [isError,setIsError]=useState(false);
  const currentUser=JSON.parse(localStorage.getItem('dreams_user')||'{}');
  function load(){Promise.all([api(`/tasks${showArchived?'?includeArchived=true':''}`),api('/users')]).then(([tasks,staff])=>{setRows(tasks);setUsers(staff)}).catch(e=>{setMessage(e.message);setIsError(true)})}
  useEffect(()=>{load()},[showArchived]);
  function openEditor(task=null){setEditing(task);setForm(task?{title:task.title,description:task.description||'',assignedTo:task.assignedTo||'',priority:task.priority||'Medium',deadline:task.deadline?new Date(task.deadline).toISOString().slice(0,16):'',publishAnnouncement:false,sendEmail:false}:{title:'',description:'',assignedTo:'',priority:'Medium',deadline:'',publishAnnouncement:true,sendEmail:false});setShow(true)}
  async function submit(e){
    e.preventDefault();setMessage('');
    try {
      const result=await api(editing?`/tasks/${editing.id}`:'/tasks',{method:editing?'PATCH':'POST',body:JSON.stringify(form)});
      if(editing){setMessage('Task updated.');setIsError(false);setShow(false);setEditing(null);await load();return}
      const task=result.task||result;
      setRows(current=>[...current,{...task,assigned_name:users.find(user=>user.id===task.assignedTo)?.name||''}]);
      setMessage([`Task "${task.title}" created.`,result.announcement?'Published to Announcements.':'',result.emailSent?'Email sent to the assignee.':''].filter(Boolean).join(' '));
      setIsError(false);setShow(false);
      setForm({title:'',description:'',assignedTo:'',priority:'Medium',deadline:'',publishAnnouncement:true,sendEmail:false});
    } catch(e) {
      if(e.data?.task){
        setRows(current=>[...current,{...e.data.task,assigned_name:users.find(user=>user.id===e.data.task.assignedTo)?.name||''}]);
        setShow(false);
      }
      setMessage(e.message);setIsError(true);
    }
  }
  async function toggleArchive(task){const archived=!task.archivedAt;if(archived&&!confirm(`Archive task "${task.title}"?`))return;try{await setArchived('task',task.id,archived);setMessage(archived?'Task archived.':'Task restored.');setIsError(false);await load()}catch(e){setMessage(e.message);setIsError(true)}}
  async function retryEmail(task){
    try{await api(`/tasks/${task.id}/email`,{method:'POST'});setRows(current=>current.map(row=>row.id===task.id?{...row,emailStatus:'Sent'}:row));setMessage(`Task email sent to ${task.assigned_name||'the assignee'}.`);setIsError(false)}
    catch(e){setMessage(e.message);setIsError(true)}
  }
  return <>
    <PageHeader title="Tasks" subtitle="Assign responsibilities, publish updates, and notify assignees." action={<button className="primary" onClick={()=>openEditor()}><Plus size={17}/>New task</button>}/>
    {message&&<div className={isError?'alert':'success-message'} role="status">{message}</div>}
    <ArchiveToggle showArchived={showArchived} onChange={setShowArchived}/>
    <div className="task-board">{['Pending','In progress','Under review','Completed'].map(status=><section key={status} className="task-column"><header><h3>{status}</h3><span>{rows.filter(r=>r.status===status).length}</span></header>{rows.filter(r=>r.status===status).map(r=><article key={r.id}><span className={'priority '+r.priority.toLowerCase()}>{r.priority}</span>{r.archivedAt&&<span className="badge danger">Archived</span>}<h4>{r.title}</h4><p>{r.description||'No description'}</p><small>{r.assigned_name||'Unassigned'} · {r.deadline?new Date(r.deadline).toLocaleString():'No deadline'}</small>{r.emailStatus&&<small>Email: {r.emailStatus}</small>}{r.emailStatus==='Failed'&&<button className="secondary" onClick={()=>retryEmail(r)}>Retry email</button>}<div className="record-actions">{([r.created_by,r.assignedTo].includes(currentUser.id)||['System Administrator','Managing Director','Shareholder-Director','Operations Manager'].includes(currentUser.role))&&<button className="secondary" onClick={()=>openEditor(r)}><Edit3 size={15}/>Edit</button>}{(r.created_by===currentUser.id||['System Administrator','Managing Director','Shareholder-Director','Operations Manager'].includes(currentUser.role))&&<button className="secondary" onClick={()=>toggleArchive(r)}>{r.archivedAt?'Restore':'Archive'}</button>}</div></article>)}</section>)}</div>
    {show&&<Modal title={editing?'Edit task':'Create task'} onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}>
      <label className="span">Title<input required value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
      <label className="span">Description<textarea value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
      <label>Assignee<CustomSelect value={form.assignedTo} onChange={e=>setForm({...form,assignedTo:e.target.value})}><option value="">Unassigned</option>{users.filter(user=>user.active!==false).map(user=><option key={user.id} value={user.id}>{user.name} · {user.personalEmail||user.email}</option>)}</CustomSelect></label>
      <label>Priority<CustomSelect value={form.priority} onChange={e=>setForm({...form,priority:e.target.value})}><option>Low</option><option>Medium</option><option>High</option></CustomSelect></label>
      <label>Deadline<input type="datetime-local" value={form.deadline} onChange={e=>setForm({...form,deadline:e.target.value})}/></label>
      {editing&&<label>Status<CustomSelect value={form.status||editing.status} onChange={e=>setForm({...form,status:e.target.value})}>{['Pending','In progress','Under review','Completed'].map(status=><option key={status}>{status}</option>)}</CustomSelect></label>}
      {!editing&&<><label className="check-option span"><input type="checkbox" checked={form.publishAnnouncement} onChange={e=>setForm({...form,publishAnnouncement:e.target.checked})}/> Publish task to company-wide Announcements</label><label className="check-option span"><input type="checkbox" checked={form.sendEmail} onChange={e=>setForm({...form,sendEmail:e.target.checked})}/> Email the assignee's personal email address</label><small className="span">Email delivery requires SMTP_HOST, SMTP_PORT, SMTP_FROM, and optional SMTP_USER/SMTP_PASS server configuration.</small></>}
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">{editing?'Save task':'Create task'}</button></div>
    </form></Modal>}
  </>;
}

function Calendar(){
  const [rows,setRows]=useState([]);const [show,setShow]=useState(false);const [editing,setEditing]=useState(null);const [showArchived,setShowArchived]=useState(false);
  const [currentMonth,setCurrentMonth]=useState(()=>new Date(new Date().getFullYear(),new Date().getMonth(),1));
  const [selectedDate,setSelectedDate]=useState(()=>new Date());const [message,setMessage]=useState('');const [error,setError]=useState(false);
  const emptyForm={title:'',description:'',startAt:'',endAt:'',eventType:'Meeting',location:'',attendees:''};
  const [form,setForm]=useState(emptyForm);const user=JSON.parse(localStorage.getItem('dreams_user')||'{}');
  function load(){api(`/events${showArchived?'?includeArchived=true':''}`).then(setRows).catch(e=>{setMessage(e.message);setError(true)})}useEffect(()=>{load()},[showArchived]);
  function localInput(date){const adjusted=new Date(date.getTime()-date.getTimezoneOffset()*60000);return adjusted.toISOString().slice(0,16)}
  function openCreate(date=selectedDate){
    setSelectedDate(new Date(date));
    const start=new Date(date);start.setHours(9,0,0,0);const end=new Date(start);end.setHours(10);
    setEditing(null);setForm({...emptyForm,startAt:localInput(start),endAt:localInput(end)});setShow(true);
  }
  function openEdit(event){setEditing(event);setForm({title:event.title,description:event.description||'',startAt:localInput(new Date(event.start_at)),endAt:localInput(new Date(event.end_at||event.start_at)),eventType:event.event_type||'Meeting',location:event.location||'',attendees:event.attendees||''});setShow(true)}
  async function submit(e){
    e.preventDefault();setMessage('');
    try{
      await api(editing?`/events/${editing.id}`:'/events',{method:editing?'PATCH':'POST',body:JSON.stringify(form)});
      setShow(false);setEditing(null);setMessage(editing?'Calendar event updated.':'Calendar event scheduled.');setError(false);load();
    }catch(e){setMessage(e.message);setError(true)}
  }
  async function toggleArchive(event){
    const archived=!event.archivedAt;
    if(archived&&!confirm(`Archive "${event.title}"? It can be restored later.`))return;
    try{await setArchived('event',event.id,archived);setMessage(archived?'Calendar event archived.':'Calendar event restored.');setError(false);load()}catch(e){setMessage(e.message);setError(true)}
  }
  const monthStart=new Date(currentMonth.getFullYear(),currentMonth.getMonth(),1);
  const gridStart=new Date(monthStart);gridStart.setDate(1-monthStart.getDay());
  const days=Array.from({length:42},(_,index)=>{const date=new Date(gridStart);date.setDate(gridStart.getDate()+index);return date});
  function eventsForDay(day){const start=new Date(day.getFullYear(),day.getMonth(),day.getDate());const end=new Date(start);end.setDate(end.getDate()+1);return rows.filter(event=>new Date(event.start_at)<end&&new Date(event.end_at||event.start_at)>=start)}
  const selectedEvents=eventsForDay(selectedDate);
  const isOwner=event=>event.created_by===user.id||['System Administrator','Managing Director','Shareholder-Director','Operations Manager'].includes(user.role);
  return <>
    <PageHeader title="Company calendar" subtitle="Plan meetings, deliveries, activities, and the full company schedule." action={<button className="primary" onClick={()=>openCreate()}><Plus size={17}/>Add event</button>}/>
    {message&&<div className={error?'alert':'success-message'} role="status">{message}</div>}
    <ArchiveToggle showArchived={showArchived} onChange={setShowArchived}/>
    <section className="calendar-shell">
      <div className="calendar-toolbar"><button className="secondary" onClick={()=>{const today=new Date();setCurrentMonth(new Date(today.getFullYear(),today.getMonth(),1));setSelectedDate(today)}}>Today</button><div className="calendar-month-nav"><button className="secondary" aria-label="Previous month" onClick={()=>setCurrentMonth(new Date(currentMonth.getFullYear(),currentMonth.getMonth()-1,1))}>‹</button><h2>{currentMonth.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</h2><button className="secondary" aria-label="Next month" onClick={()=>setCurrentMonth(new Date(currentMonth.getFullYear(),currentMonth.getMonth()+1,1))}>›</button></div></div>
      <div className="calendar-grid calendar-weekdays">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=><strong key={day}>{day}</strong>)}</div>
      <div className="calendar-grid">{days.map(day=>{
        const dayEvents=eventsForDay(day);const selected=day.toDateString()===selectedDate.toDateString();
        return <div key={day.toISOString()} className={`calendar-day${day.getMonth()!==currentMonth.getMonth()?' outside':''}${selected?' selected':''}`} onClick={()=>setSelectedDate(day)} onDoubleClick={()=>openCreate(day)}>
          <button className="calendar-day-number" onClick={()=>setSelectedDate(day)}>{day.getDate()}</button>
          {dayEvents.slice(0,3).map(event=><div key={event.id} role="button" tabIndex={0} className="calendar-event" onClick={e=>{e.stopPropagation();openEdit(event)}} onKeyDown={e=>{if(e.key==='Enter'){e.stopPropagation();openEdit(event)}}}>{event.title}</div>)}
          {dayEvents.length>3&&<small>+{dayEvents.length-3} more</small>}
        </div>;
      })}</div>
    </section>
    <section className="card calendar-agenda"><header><div><h3>{selectedDate.toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'})}</h3><p>{selectedEvents.length} scheduled event{selectedEvents.length===1?'':'s'}</p></div><button className="secondary" onClick={()=>openCreate(selectedDate)}><Plus size={16}/>Add to this day</button></header>
      {!selectedEvents.length?<EmptyTable title="Nothing scheduled for this day"/>:<div className="event-list">{selectedEvents.map(event=><article key={event.id}><div className="date-box"><CalendarDays size={20}/></div><div><span className="badge">{event.archivedAt?'Archived':event.event_type||'Event'}</span><h3>{event.title}</h3><p>{event.description||'No description'} · {event.location||'No location'}</p><small>{event.attendees?`Attendees: ${event.attendees}`:''}</small></div><div className="calendar-event-actions"><time>{new Date(event.start_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}–{new Date(event.end_at||event.start_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time>{isOwner(event)&&<><button className="secondary" onClick={()=>openEdit(event)}><Edit3 size={15}/>Edit</button><button className="secondary" onClick={()=>toggleArchive(event)}>{event.archivedAt?'Restore':'Archive'}</button></>}</div></article>)}</div>}
    </section>
    {show&&<Modal title={editing?'Edit calendar event':'Schedule calendar event'} onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}>
      <label className="span">Event or meeting title<input required value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
      <label className="span">Agenda and details<textarea rows="4" value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
      <label>Type<CustomSelect value={form.eventType} onChange={e=>setForm({...form,eventType:e.target.value})}>{['Meeting','Delivery','Training','Campaign','Deadline','Appointment','Other'].map(type=><option key={type}>{type}</option>)}</CustomSelect></label>
      <label>Location or meeting link<input value={form.location} onChange={e=>setForm({...form,location:e.target.value})}/></label>
      <label>Starts<input required type="datetime-local" value={form.startAt} onChange={e=>setForm({...form,startAt:e.target.value})}/></label>
      <label>Ends<input required type="datetime-local" value={form.endAt} onChange={e=>setForm({...form,endAt:e.target.value})}/></label>
      <label className="span">Attendees<input value={form.attendees} onChange={e=>setForm({...form,attendees:e.target.value})} placeholder="Names or email addresses"/></label>
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Close</button><button className="primary">{editing?'Save changes':'Schedule event'}</button></div>
    </form></Modal>}
  </>;
}

function LegacyAnnouncements(){
  const [rows,setRows]=useState([]);const [show,setShow]=useState(false);const [editing,setEditing]=useState(null);const [showArchived,setShowArchived]=useState(false);
  const [form,setForm]=useState({title:'',body:''});const [replyDrafts,setReplyDrafts]=useState({});const [replyParents,setReplyParents]=useState({});
  const [replyEditing,setReplyEditing]=useState(null);const [replyText,setReplyText]=useState('');
  const [message,setMessage]=useState('');const [isError,setIsError]=useState(false);
  const user=JSON.parse(localStorage.getItem('dreams_user')||'{}');
  function load(){api(`/announcements${showArchived?'?includeArchived=true':''}`).then(setRows).catch(e=>{setMessage(e.message);setIsError(true)})}useEffect(()=>{load()},[showArchived]);useEffect(()=>{const refresh=()=>load();window.addEventListener('dreams-notification',refresh);return()=>window.removeEventListener('dreams-notification',refresh)},[showArchived]);
  function mayEdit(authorId){return authorId===user.id||['System Administrator','Managing Director','Shareholder-Director','Operations Manager'].includes(user.role)}
  function mayEditReply(reply){return reply.authorId===user.id}
  function beginEdit(announcement){setEditing(announcement);setForm({title:announcement.title,body:announcement.body});setShow(true)}
  async function submit(e){
    e.preventDefault();setMessage('');
    try{await api(editing?`/announcements/${editing.id}`:'/announcements',{method:editing?'PATCH':'POST',body:JSON.stringify(form)});setShow(false);setEditing(null);setForm({title:'',body:''});setMessage(editing?'Announcement updated.':'Announcement published to everyone.');setIsError(false);load()}
    catch(e){setMessage(e.message);setIsError(true)}
  }
  async function submitReply(e,announcement){
    e.preventDefault();const body=replyDrafts[announcement.id]||'';
    try{await api(`/announcements/${announcement.id}/replies`,{method:'POST',body:JSON.stringify({body,parentReplyId:replyParents[announcement.id]||null})});setReplyDrafts(current=>({...current,[announcement.id]:''}));setReplyParents(current=>({...current,[announcement.id]:null}));setIsError(false);load()}
    catch(e){setMessage(e.message);setIsError(true)}
  }
  async function saveReply(announcementId,replyId){
    try{await api(`/announcements/${announcementId}/replies/${replyId}`,{method:'PATCH',body:JSON.stringify({body:replyText})});setReplyEditing(null);setReplyText('');setIsError(false);load()}
    catch(e){setMessage(e.message);setIsError(true)}
  }
  async function toggleArchive(announcement){const archived=!announcement.archivedAt;if(archived&&!confirm(`Archive "${announcement.title}"? Its discussion history will be retained.`))return;try{await setArchived('announcement',announcement.id,archived);setMessage(archived?'Announcement archived.':'Announcement restored.');setIsError(false);load()}catch(e){setMessage(e.message);setIsError(true)}}
  return <>
    <PageHeader title="Announcements" subtitle="Company-wide notices with permanent, searchable conversation history." action={<button className="primary" onClick={()=>{setEditing(null);setForm({title:'',body:''});setShow(true)}}><Plus size={17}/>Publish</button>}/>
    {message&&<div className={isError?'alert':'success-message'} role="status">{message}</div>}
    <ArchiveToggle showArchived={showArchived} onChange={setShowArchived}/>
    <div className="announcement-list">{rows.map(announcement=><article key={announcement.id} className="announcement-card">
      <div className="megaphone"><Megaphone/></div><div className="announcement-content"><div className="announcement-heading"><h3>{announcement.title}</h3>{announcement.archivedAt&&<span className="badge danger">Archived</span>}{mayEdit(announcement.published_by)&&<><button className="secondary" onClick={()=>beginEdit(announcement)}><Edit3 size={15}/>Edit</button><button className="secondary" onClick={()=>toggleArchive(announcement)}>{announcement.archivedAt?'Restore':'Archive'}</button></>}</div>
        <p className="announcement-body">{announcement.body}</p><small>Published by {announcement.published_name||'Management'} · {new Date(announcement.published_at).toLocaleString()}{announcement.edited_at?' · Edited':''}{announcement.sourceTaskId?' · Task update':''}</small>
        <div className="announcement-replies"><h4>Conversation ({(announcement.replies||[]).length})</h4>
          {(announcement.replies||[]).map(reply=><div key={reply.id} className={`announcement-reply${reply.parentReplyId?' nested':''}${reply.authorId===user.id?' own':''}`}>
            <div className="reply-meta"><strong>{reply.authorName||'Employee'}</strong><small>{new Date(reply.createdAt).toLocaleString()}{reply.editedAt?' · Edited':''}</small></div>
            {replyEditing?.announcementId===announcement.id&&replyEditing.replyId===reply.id?<div className="reply-edit"><textarea rows="2" value={replyText} onChange={e=>setReplyText(e.target.value)}/><button className="primary" onClick={()=>saveReply(announcement.id,reply.id)}>Save</button><button className="secondary" onClick={()=>setReplyEditing(null)}>Cancel</button></div>:<p>{reply.body}</p>}
            {mayEditReply(reply)&&replyEditing?.replyId!==reply.id&&<button className="text-button" onClick={()=>{setReplyEditing({announcementId:announcement.id,replyId:reply.id});setReplyText(reply.body)}}>Edit</button>}
            <button className="text-button" onClick={()=>setReplyParents(current=>({...current,[announcement.id]:reply.id}))}>Reply</button>
            {reply.parentReplyId&&<small>Replying to another comment</small>}
          </div>)}
          <form className="reply-form" onSubmit={e=>submitReply(e,announcement)}><input aria-label={`Reply to ${announcement.title}`} value={replyDrafts[announcement.id]||''} onChange={e=>setReplyDrafts(current=>({...current,[announcement.id]:e.target.value}))} placeholder={replyParents[announcement.id]?'Write a response to this comment…':'Write a reply or comment…'} required/><button className="secondary"><Plus size={15}/>Reply</button>{replyParents[announcement.id]&&<button type="button" className="secondary" onClick={()=>setReplyParents(current=>({...current,[announcement.id]:null}))}>Cancel thread reply</button>}</form>
        </div>
      </div>
    </article>)}</div>{!rows.length&&<EmptyTable title={showArchived?'No archived announcements':'No announcements'}/>}
    {show&&<Modal title={editing?'Edit announcement':'Publish announcement'} onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}><label className="span">Title<input required value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label><label className="span">Message<textarea required rows="5" value={form.body} onChange={e=>setForm({...form,body:e.target.value})}/></label><div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">{editing?'Save changes':'Publish to everyone'}</button></div></form></Modal>}
  </>;
}

function Employees(){
  const [rows,setRows]=useState([]);const [locations,setLocations]=useState([]);const [show,setShow]=useState(false);const [editing,setEditing]=useState(null);const [showArchived,setShowArchived]=useState(false);
  const [form,setForm]=useState({name:'',email:'',personalEmail:'',password:'',role:'Sales Employee',locationId:'',active:true});
  const [message,setMessage]=useState('');const [isError,setIsError]=useState(false);
  const roles=['Managing Director','Shareholder-Director','System Administrator','Operations Manager','Warehouse Manager','Warehouse Employee','Sales Employee','Finance Officer','HR Officer','Marketing Officer','Department Manager'];
  const currentUser=JSON.parse(localStorage.getItem('dreams_user')||'{}');
  const canManageUsers=['System Administrator','Managing Director','Shareholder-Director'].includes(currentUser.role);
  function load(){Promise.all([api(`/users${showArchived?'?includeArchived=true':''}`),api('/locations')]).then(([users,allLocations])=>{setRows(users);setLocations(allLocations)}).catch(e=>{setMessage(e.message);setIsError(true)})}useEffect(()=>{load()},[showArchived]);
  function openEditor(user=null){setEditing(user);setForm(user?{name:user.name,email:user.email,personalEmail:user.personalEmail||user.email,password:'',role:user.role,locationId:user.locationId||'',active:user.active!==false}:{name:'',email:'',personalEmail:'',password:'',role:'Sales Employee',locationId:'',active:true});setShow(true)}
  async function submit(e){
    e.preventDefault();setMessage('');
    const body={...form};if(editing&&!body.password)delete body.password;
    try{const saved=await api(editing?`/users/${editing.id}`:'/users',{method:editing?'PATCH':'POST',body:JSON.stringify(body)});setRows(current=>editing?current.map(user=>user.id===saved.id?saved:user):[...current,saved]);setShow(false);setMessage(editing?'User account updated.':'User account created.');setIsError(false)}
    catch(e){setMessage(e.message);setIsError(true)}
  }
  async function toggleArchive(user){const archived=!user.archivedAt;if(archived&&!confirm(`Archive employee account for ${user.name}? They will no longer be able to sign in.`))return;try{await setArchived('employee',user.id,archived);setMessage(archived?'Employee account archived.':'Employee account restored.');setIsError(false);load()}catch(e){setMessage(e.message);setIsError(true)}}
  return <>
    <PageHeader title="System users" subtitle="Manage login usernames, personal emails, passwords, roles, and location access." action={canManageUsers&&<button className="primary" onClick={()=>openEditor()}><Plus size={17}/>Add user</button>}/>
    {message&&<div className={isError?'alert':'success-message'} role="status">{message}</div>}
    {!canManageUsers&&<p className="system-note">Only a System Administrator, Managing Director, or Shareholder-Director can change account credentials or assign roles.</p>}
    <ArchiveToggle showArchived={showArchived} onChange={setShowArchived}/>
    <section className="table-card"><table><thead><tr><th>User</th><th>Username / login</th><th>Personal email</th><th>Role</th><th>Location</th><th>Status</th>{canManageUsers&&<th>Access</th>}</tr></thead><tbody>{rows.map(user=><tr key={user.id}><td><strong>{user.name}</strong></td><td>{user.email}</td><td>{user.personalEmail||user.email}</td><td>{user.role}</td><td>{user.location_name||'Company-wide'}</td><td><span className={`badge ${user.archivedAt?'danger':user.active?'success':'warning'}`}>{user.archivedAt?'Archived':user.active?'Active':'Inactive'}</span></td>{canManageUsers&&<td className="record-actions"><button className="secondary" onClick={()=>openEditor(user)}><Edit3 size={15}/>Edit</button><button className="secondary" onClick={()=>toggleArchive(user)}>{user.archivedAt?'Restore':'Archive'}</button></td>}</tr>)}</tbody></table>{!rows.length&&<EmptyTable title={showArchived?'No archived employees':'No system users'}/>}</section>
    {show&&<Modal title={editing?'Edit system user':'Create system user'} onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}>
      <label>Full name<input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
      <label>Username / login email<input required type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></label>
      <label>Personal email for task notices<input type="email" value={form.personalEmail} onChange={e=>setForm({...form,personalEmail:e.target.value})}/></label>
      <label>{editing?'Set a new password (optional)':'Password'}<input type="password" minLength="8" required={!editing} value={form.password} onChange={e=>setForm({...form,password:e.target.value})} placeholder={editing?'Leave blank to keep current password':'At least 8 characters'}/></label>
      <label>Role<CustomSelect value={form.role} onChange={e=>setForm({...form,role:e.target.value})}>{roles.map(role=><option key={role}>{role}</option>)}</CustomSelect></label>
      <label>Business location<CustomSelect value={form.locationId} onChange={e=>setForm({...form,locationId:e.target.value})}><option value="">Company-wide</option>{locations.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}</CustomSelect></label>
      {editing&&<label className="check-option span"><input type="checkbox" checked={form.active} onChange={e=>setForm({...form,active:e.target.checked})}/> Account is active</label>}
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">{editing?'Save user':'Create account'}</button></div>
    </form></Modal>}
  </>;
}

function Documents(){
  const [rows,setRows]=useState([]);const [showArchived,setShowArchived]=useState(false);const [editing,setEditing]=useState(null);const [name,setName]=useState('');
  const [error,setError]=useState('');
  function load(){api(`/documents${showArchived?'?includeArchived=true':''}`).then(setRows).catch(e=>setError(e.message))}useEffect(()=>{load()},[showArchived]);
  async function upload(e){
    const file=e.target.files[0];if(!file)return;
    setError('');
    try{
      const fd=new FormData();fd.append('file',file);
      const r=await fetch('/api/documents',{method:'POST',headers:{Authorization:'Bearer '+getToken()},body:fd});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(d.error||'Upload failed');
      setRows(v=>[d,...v]);
    }catch(e){setError(e.message);} finally{e.target.value='';}
  }
  async function download(file){
    setError('');
    try{
      const response=await fetch(`/api/documents/${encodeURIComponent(file.filename)}`,{headers:{Authorization:'Bearer '+getToken()}});
      if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||'Download failed');}
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement('a');link.href=url;link.download=file.originalName;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){setError(e.message);}
  }
  async function saveName(e){e.preventDefault();try{const updated=await api(`/documents/${encodeURIComponent(editing.filename)}`,{method:'PATCH',body:JSON.stringify({originalName:name})});setRows(current=>current.map(file=>file.filename===updated.filename?updated:file));setEditing(null);setError('')}catch(e){setError(e.message)}}
  async function toggleArchive(file){const archived=!file.archivedAt;if(archived&&!confirm(`Archive "${file.originalName}"? The file will be retained and can be restored.`))return;try{await setArchived('document',file.filename,archived);await load()}catch(e){setError(e.message)}}
  return <><PageHeader title="Documents" subtitle="Central storage for company records." action={<label className="primary upload-btn"><Plus size={17}/>Upload<input type="file" onChange={upload}/></label>}/>
    {error&&<div className="alert">{error}</div>}
    <ArchiveToggle showArchived={showArchived} onChange={setShowArchived}/>
    <section className="document-grid">{rows.map(r=><article key={r.filename}><div className="doc-icon"><FileText/></div><h3>{r.originalName}</h3>{r.archivedAt&&<span className="badge danger">Archived</span>}<p>{Math.ceil(r.size/1024)} KB</p><div className="record-actions"><button className="secondary" type="button" onClick={()=>download(r)}>Download</button><button className="secondary" type="button" onClick={()=>{setEditing(r);setName(r.originalName)}}>Rename</button><button className="secondary" type="button" onClick={()=>toggleArchive(r)}>{r.archivedAt?'Restore':'Archive'}</button></div></article>)}</section>{!rows.length&&<EmptyTable title={showArchived?'No archived documents':'No uploaded documents'}/>}
    {editing&&<Modal title="Rename document" onClose={()=>setEditing(null)}><form className="form-grid" onSubmit={saveName}><label className="span">File display name<input required value={name} onChange={e=>setName(e.target.value)}/></label><div className="form-actions span"><button type="button" className="secondary" onClick={()=>setEditing(null)}>Cancel</button><button className="primary">Save name</button></div></form></Modal>}
  </>;
}

function Reports(){
  const [sales,setSales]=useState([]);const [error,setError]=useState('');
  const [searchParams,setSearchParams]=useSearchParams();const search=searchParams.get('search')||'';
  useEffect(()=>{api('/sales').then(setSales).catch(e=>setError(e.message));},[]);
  const filteredSales=sales.filter(sale=>[sale.receipt_number,sale.customer_name,sale.location_name,sale.cashier_name].join(' ').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const total=filteredSales.reduce((sum,row)=>sum+Number(row.total),0);
  function updateSearch(value){const next=new URLSearchParams(searchParams);if(value.trim())next.set('search',value);else next.delete('search');setSearchParams(next,{replace:true})}
  const exported=()=>{
    const escape=value=>`"${String(value ?? '').replace(/"/g,'""')}"`;
    const csv=['Receipt,Date,Location,Sales type,Total,Status',...filteredSales.map(s=>[s.receipt_number,s.created_at,s.location_name,s.sale_type,s.total,s.status].map(escape).join(','))].join('\n');
    const blob=new Blob([csv],{type:'text/csv'});
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download='dreams-sales-report.csv';a.click();
    URL.revokeObjectURL(a.href);
  };
  if(error)return <div className="alert">{error}</div>;
  return <><PageHeader title="Reports" subtitle="Generate and export management reports." action={<button className="primary" onClick={exported}>Export CSV</button>}/>
    <InlineSearch value={search} onChange={updateSearch} placeholder="Search receipt, customer, location, or cashier…"/>
    <div className="kpis"><article><span>Completed sales</span><strong>{filteredSales.length}</strong></article><article><span>Revenue recorded</span><strong>KSh {total.toLocaleString()}</strong></article></div>
    <section className="table-card"><table><thead><tr><th>Receipt</th><th>Date</th><th>Location</th><th>Type</th><th>Sold by</th><th>Total</th></tr></thead><tbody>{filteredSales.map(s=><tr key={s.id}><td><strong>{s.receipt_number}</strong></td><td>{new Date(s.created_at).toLocaleString()}</td><td>{s.location_name}</td><td>{s.sale_type}</td><td>{s.cashier_name}</td><td>KSh {Number(s.total).toLocaleString()}</td></tr>)}</tbody></table>{!filteredSales.length&&<EmptyTable title={search?'No sales match this search':'No sales recorded yet'}/>}</section>
  </>;
}

function Receipts(){
  const [rows,setRows]=useState([]);const [locations,setLocations]=useState([]);const [selected,setSelected]=useState(null);
  const [locationId,setLocationId]=useState('');const [searchParams,setSearchParams]=useSearchParams();const [search,setSearch]=useState(()=>searchParams.get('search')||'');const [fromDate,setFromDate]=useState('');const [toDate,setToDate]=useState('');
  const [paperWidth,setPaperWidth]=useState('80');const [error,setError]=useState('');
  useEffect(()=>{setSearch(searchParams.get('search')||'')},[searchParams]);
  function updateSearch(value){setSearch(value);const next=new URLSearchParams(searchParams);if(value.trim())next.set('search',value);else next.delete('search');setSearchParams(next,{replace:true})}
  async function load(){
    try{const [receipts,allLocations]=await Promise.all([api('/receipts'),api('/locations')]);setRows(receipts);setLocations(allLocations);setError('');}
    catch(e){setError(e.message);}
  }
  useEffect(()=>{load()},[]);
  const query=search.trim().toLowerCase();
  const endDate=toDate?new Date(`${toDate}T00:00:00`):null;
  if(endDate)endDate.setDate(endDate.getDate()+1);
  const filtered=rows.filter(receipt=>{
    const date=new Date(receipt.created_at);
    const text=[receipt.receipt_number,receipt.customer_name,receipt.cashier_name,receipt.location_name].join(' ').toLowerCase();
    return (!query||text.includes(query))
      &&(!locationId||receipt.locationId===locationId)
      &&(!fromDate||date>=new Date(`${fromDate}T00:00:00`))
      &&(!endDate||date<endDate);
  }).slice().reverse();
  async function printReceipt(receipt){
    try{await api(`/receipts/${encodeURIComponent(receipt.id)}/print`,{method:'POST'});window.print();}
    catch(e){setError(e.message);}
  }
  return <>
    <PageHeader title="Receipts archive" subtitle="Find completed sales and retrieve or reprint their original receipts."/>
    {error&&!show&&!review&&<div className="alert" role="alert">{error}</div>}
    <div className="receipt-filters">
      <label className="receipt-search"><Search size={16}/><input aria-label="Search receipts" placeholder="Receipt number, customer, employee…" value={search} onChange={e=>updateSearch(e.target.value)}/></label>
      <CustomSelect aria-label="Filter by location" value={locationId} onChange={e=>setLocationId(e.target.value)}><option value="">All accessible locations</option>{locations.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}</CustomSelect>
      <label>From<input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)}/></label>
      <label>To<input type="date" value={toDate} onChange={e=>setToDate(e.target.value)}/></label>
      <button className="secondary" type="button" onClick={load}><RefreshCw size={15}/>Refresh</button>
    </div>
    <section className="table-card"><table><thead><tr><th>Receipt</th><th>Date and time</th><th>Customer</th><th>Location</th><th>Sold by</th><th>Total</th><th></th></tr></thead><tbody>
      {filtered.map(receipt=><tr key={receipt.id}><td><strong>{receipt.receipt_number}</strong><small>{receipt.saleType||receipt.sale_type}</small>{receipt.historicalEntry&&<small>Historical entry</small>}</td><td><time dateTime={receipt.created_at}>{new Date(receipt.created_at).toLocaleString()}</time></td><td>{receipt.customer_name||receipt.customerName||'Walk-in customer'}</td><td>{receipt.location_name||receipt.locationName}</td><td>{receipt.cashier_name||receipt.cashierName}</td><td>KSh {Number(receipt.total).toLocaleString()}</td><td><button className="secondary" type="button" onClick={()=>setSelected(receipt)}>View / reprint</button></td></tr>)}
    </tbody></table>{!filtered.length&&<EmptyTable title={rows.length?'No receipts match these filters':'No saved receipts yet'}/>}</section>
    {selected&&<Modal title={`Receipt ${selected.receipt_number}`} onClose={()=>setSelected(null)}><ReceiptSlip receipt={selected} paperWidth={paperWidth} onPaperWidthChange={setPaperWidth} onPrint={()=>printReceipt(selected)}/></Modal>}
  </>;
}

function AuditControls(){
  const [rows,setRows]=useState([]);const [search,setSearch]=useState('');const [error,setError]=useState('');
  async function load(){try{setRows(await api('/audit'));setError('')}catch(e){setError(e.message)}}
  useEffect(()=>{load()},[]);
  const query=search.trim().toLowerCase();
  const filtered=rows.filter(entry=>`${entry.type} ${entry.reference||''} ${entry.userName||entry.userId||''} ${JSON.stringify(entry.details||{})}`.toLowerCase().includes(query));
  function displayType(entry){return entry.type==='API_ACTIVITY'?`${entry.details?.method||''} ${entry.details?.path||''}`:String(entry.type||'Activity').replace(/_/g,' ')}
  return <>
    <PageHeader title="Audit controls" subtitle="Timestamped history of sign-ins, data access, changes, and receipt print requests." action={<button className="secondary" type="button" onClick={load}><RefreshCw size={15}/>Refresh activity</button>}/>
    {error&&<div className="alert" role="alert">{error}</div>}
    <label className="audit-search"><Search size={16}/><input aria-label="Search audit activity" placeholder="Search user, activity, reference, or details…" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    <section className="table-card audit-table"><table><thead><tr><th>Exact date and time</th><th>User</th><th>Activity</th><th>Reference</th><th>Location</th><th>Result / details</th></tr></thead><tbody>
      {filtered.map(entry=><tr key={entry.id}><td><time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString(undefined,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}</time><small>{entry.createdAt}</small></td><td>{entry.userName||entry.userId||'System'}</td><td>{displayType(entry)}</td><td>{entry.reference||'—'}</td><td>{entry.location||'Company-wide'}</td><td>{entry.details?.statusCode?`HTTP ${entry.details.statusCode}`:JSON.stringify(entry.details||{})}</td></tr>)}
    </tbody></table>{!filtered.length&&<EmptyTable title={rows.length?'No activity matches your search':'No audit activity recorded yet'}/>}</section>
  </>;
}

function StockAdjustments(){
  const [rows,setRows]=useState([]);const [locations,setLocations]=useState([]);const [products,setProducts]=useState([]);
  const [show,setShow]=useState(false);const [form,setForm]=useState({locationId:'',reason:'',items:[]});const [error,setError]=useState('');
  function load(){Promise.all([api('/stock-adjustments'),api('/locations'),api('/products')]).then(([a,l,p])=>{setRows(a);setLocations(l);setProducts(p);})}
  useEffect(load,[]);
  function addItem(){setForm({...form,items:[...form.items,{productId:'',newCartons:'0',newPacks:'0',notes:''}]})}
  function removeItem(i){setForm({...form,items:form.items.filter((_,idx)=>idx!==i)})}
  async function submit(e){e.preventDefault();setError('');try{await api('/stock-adjustments',{method:'POST',body:JSON.stringify({...form,items:form.items.map(item=>({...item,newCartons:Number(item.newCartons),newPacks:Number(item.newPacks)}))})});setShow(false);setForm({locationId:'',reason:'',items:[]});load()}catch(e){setError(e.message)}}
  async function approve(id){await api(`/stock-adjustments/${id}/approve`,{method:'PATCH'});load();}
  return <>
    <PageHeader title="Stock adjustments" subtitle="Set sealed cartons and loose packs separately. Each carton contains 24 packs." action={<button className="primary" onClick={()=>setShow(true)}><Plus size={17}/>New adjustment</button>}/>
    <section className="table-card"><table><thead><tr><th>Reference</th><th>Location</th><th>Reason</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><strong>{r.reference}</strong></td><td>{r.location_name}</td><td>{r.reason}</td><td><span className={'badge '+(r.status==='Approved'?'success':r.status==='Pending'?'warning':'danger')}>{r.status}</span></td><td>{new Date(r.created_at).toLocaleDateString()}</td><td>{r.status==='Pending'&&<button className="secondary" onClick={()=>approve(r.id)}>Approve</button>}</td></tr>)}</tbody></table></section>
    {show&&<Modal title="Create stock adjustment" onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}>
      {error&&<div className="alert span" role="alert">{error}</div>}
      <label>Location<CustomSelect value={form.locationId} onChange={e=>setForm({...form,locationId:e.target.value})} required><option value="">Select location</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</CustomSelect></label>
      <label>Reason<input required value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})}/></label>
      <h4>Items (sealed cartons and loose packs)</h4>{form.items.map((item,i)=><div key={i} className="item-row"><CustomSelect aria-label="Adjustment product" value={item.productId} onChange={e=>setForm({...form,items:form.items.map((x,idx)=>idx===i?{...x,productId:e.target.value}:x)})}><option value="">Select product</option>{products.filter(product=>item.productId===product.id||!form.items.some((other,index)=>index!==i&&other.productId===product.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</CustomSelect><input aria-label="New sealed cartons" type="number" min="0" step="1" value={item.newCartons} onChange={e=>setForm({...form,items:form.items.map((x,idx)=>idx===i?{...x,newCartons:e.target.value}:x)})} placeholder="Cartons" required/><input aria-label="New loose packs" type="number" min="0" step="1" value={item.newPacks} onChange={e=>setForm({...form,items:form.items.map((x,idx)=>idx===i?{...x,newPacks:e.target.value}:x)})} placeholder="Loose packs" required/><span>Total: {Number(item.newCartons||0)*24+Number(item.newPacks||0)} packs</span><input aria-label="Adjustment notes" type="text" value={item.notes} onChange={e=>setForm({...form,items:form.items.map((x,idx)=>idx===i?{...x,notes:e.target.value}:x)})} placeholder="Notes"/><button type="button" onClick={()=>removeItem(i)}>Remove</button></div>)}{form.items.length===0&&<em>Add at least one item</em>}
      <p className="span">Enter the new stock count for each product. Each sealed carton counts as 24 packs.</p>
      <button type="button" className="secondary" onClick={addItem}>+ Add item</button>
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">Create adjustment</button></div>
    </form></Modal>}
  </>;
}
function Stocktaking(){
  const [rows,setRows]=useState([]);const [locations,setLocations]=useState([]);const [items,setItems]=useState([]);
  const [activeId,setActiveId]=useState(null);const [show,setShow]=useState(false);const [form,setForm]=useState({locationId:''});
  function load(){Promise.all([api('/stocktaking'),api('/locations')]).then(([s,l])=>{setRows(s);setLocations(l);})}
  useEffect(load,[]);
  async function start(e){e.preventDefault();const r=await api('/stocktaking',{method:'POST',body:JSON.stringify(form)});setActiveId(r.id);setShow(false);setForm({locationId:''});loadItems(r.id);load();}
  async function loadItems(id){const it=await api(`/stocktaking/${id}/items`);setItems(it);setActiveId(id);}
  async function updateItem(id,cartons,packs){await api(`/stocktaking/${activeId}/items`,{method:'PATCH',body:JSON.stringify({items:[{id,countedCartons:Number(cartons),countedPacks:Number(packs)}]})});loadItems(activeId);}
  async function verify(id=activeId){if(!id)return;await api(`/stocktaking/${id}/verify`,{method:'PATCH'});setActiveId(null);setItems([]);load();}
  return <>
    <PageHeader title="Stocktaking" subtitle="Physical stock counts and variance reconciliation." action={<button className="primary" onClick={()=>setShow(true)}><Plus size={17}/>New count</button>}/>
    {activeId&&<><h3>Count items</h3><section className="table-card"><table><thead><tr><th>Product</th><th>Recorded cartons</th><th>Recorded loose packs</th><th>Count cartons</th><th>Count loose packs</th><th>Total packs</th><th>Variance</th><th>Action</th></tr></thead><tbody>{items.map(i=>{const cartons=Number(i.counted_cartons||0);const packs=Number(i.counted_packs??i.counted_quantity??0);const counted=cartons*24+packs;return <tr key={i.id}><td>{i.name}</td><td>{i.recorded_cartons??0}</td><td>{i.recorded_packs??i.recorded_quantity}</td><td><input aria-label={`Count cartons for ${i.name}`} type="number" min="0" value={cartons} onChange={e=>updateItem(i.id,e.target.value,packs)}/></td><td><input aria-label={`Count loose packs for ${i.name}`} type="number" min="0" value={packs} onChange={e=>updateItem(i.id,cartons,e.target.value)}/></td><td>{counted}</td><td><strong>{counted-i.recorded_quantity}</strong></td><td><button className="secondary" onClick={()=>updateItem(i.id,cartons,packs)}>Save</button></td></tr>})}</tbody></table></section>{activeId&&<button className="primary" onClick={verify}>Verify stocktaking</button>}</>}
    {show&&<Modal title="Start stocktaking" onClose={()=>setShow(false)}><form className="form-grid" onSubmit={start}>
      <label>Location<CustomSelect value={form.locationId} onChange={e=>setForm({...form,locationId:e.target.value})} required><option value="">Select location</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</CustomSelect></label>
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">Start count</button></div>
    </form></Modal>}
  </>;
}
function Returns(){
  const [rows,setRows]=useState([]);const [customers,setCustomers]=useState([]);const [products,setProducts]=useState([]);const [locations,setLocations]=useState([]);
  const [show,setShow]=useState(false);const [form,setForm]=useState({customerId:'',locationId:'',returnReason:'',items:[]});
  function load(){Promise.all([api('/returns'),api('/customers'),api('/products'),api('/locations')]).then(([r,c,p,l])=>{setRows(r);setCustomers(c);setProducts(p);setLocations(l);})}
  useEffect(load,[]);
  async function submit(e){e.preventDefault();await api('/returns',{method:'POST',body:JSON.stringify(form)});setShow(false);setForm({customerId:'',locationId:'',returnReason:'',items:[]});load();}
  async function inspect(id,status){await api(`/returns/${id}/inspect`,{method:'PATCH',body:JSON.stringify({inspectionStatus:status})});load();}
  return <>
    <PageHeader title="Returns & refunds" subtitle="Customer returns, inspection and refund management." action={<button className="primary" onClick={()=>setShow(true)}><Plus size={17}/>New return</button>}/>
    <section className="table-card"><table><thead><tr><th>Return #</th><th>Customer</th><th>Reason</th><th>Inspection</th><th>Refund</th><th>Status</th><th>Actions</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><strong>{r.return_number}</strong></td><td>{r.customer_name}</td><td>{r.return_reason}</td><td><span className={'badge '+(r.inspection_status==='Approved for resale'?'success':r.inspection_status==='Awaiting inspection'?'warning':'danger')}>{r.inspection_status}</span></td><td>KSh {Number(r.refund_amount).toLocaleString()}</td><td><span className={'badge '+(r.refund_status==='Refunded'?'success':'warning')}>{r.refund_status}</span></td><td>{r.inspection_status==='Awaiting inspection'&&<><button className="secondary" onClick={()=>inspect(r.id,'Approved for resale')}>Approve</button><button className="secondary" onClick={()=>inspect(r.id,'Quarantined')}>Quarantine</button></>}</td></tr>)}</tbody></table></section>
    {show&&<Modal title="Create return" onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}>
      <label>Customer<CustomSelect value={form.customerId} onChange={e=>setForm({...form,customerId:e.target.value})} required><option value="">Select customer</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</CustomSelect></label>
      <label>Location<CustomSelect value={form.locationId} onChange={e=>setForm({...form,locationId:e.target.value})} required><option value="">Select location</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</CustomSelect></label>
      <label>Return reason<input required value={form.returnReason} onChange={e=>setForm({...form,returnReason:e.target.value})}/></label>
      <h4>Items</h4>
      {form.items.map((item,i)=><div key={i} className="item-row"><CustomSelect value={item.productId} onChange={e=>setForm({...form,items:form.items.map((x,idx)=>idx===i?{...x,productId:e.target.value}:x)})}><option value="">Select product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</CustomSelect><input type="number" min="1" value={item.quantity} onChange={e=>setForm({...form,items:form.items.map((x,idx)=>idx===i?{...x,quantity:Number(e.target.value)}:x)})} placeholder="Qty"/><input type="number" min="0" step="0.01" value={item.unitPrice} onChange={e=>setForm({...form,items:form.items.map((x,idx)=>idx===i?{...x,unitPrice:Number(e.target.value)}:x)})} placeholder="Unit price"/><CustomSelect value={item.condition} onChange={e=>setForm({...form,items:form.items.map((x,idx)=>idx===i?{...x,condition:e.target.value}:x)})}><option value="Awaiting inspection">Awaiting inspection</option><option value="Approved for resale">Approved for resale</option><option value="Quarantined">Quarantined</option><option value="Damaged">Damaged</option><option value="Written off">Written off</option></CustomSelect><button type="button" onClick={()=>{setForm({...form,items:form.items.filter((_,idx)=>idx!==i)})}}>Remove</button></div>)}
      <button type="button" className="secondary" onClick={()=>setForm({...form,items:[...form.items,{productId:'',quantity:'',unitPrice:'',condition:'Awaiting inspection'}]})}>+ Add item</button>
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">Create return</button></div>
    </form></Modal>}
  </>;
}


function Refunds(){
  const [rows,setRows]=useState([]);const [returns,setReturns]=useState([]);
  function load(){Promise.all([api('/refunds'),api('/returns')]).then(([rf,rt])=>{setRows(rf);setReturns(rt);})}
  useEffect(load,[]);
  const [show,setShow]=useState(false);const [form,setForm]=useState({returnId:'',amount:'',method:'Cash',referenceNumber:''});
  async function submit(e){e.preventDefault();await api('/refunds',{method:'POST',body:JSON.stringify(form)});setShow(false);setForm({returnId:'',amount:'',method:'Cash',referenceNumber:''});load();}
  return <>
    <PageHeader title="Refunds" subtitle="Process customer refunds." action={<button className="primary" onClick={()=>setShow(true)}><Plus size={17}/>New refund</button>}/>
    <section className="table-card"><table><thead><tr><th>Return #</th><th>Amount</th><th>Method</th><th>Reference</th><th>Status</th><th>Processed</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><strong>{r.return_number}</strong></td><td>KSh {Number(r.amount).toLocaleString()}</td><td>{r.method}</td><td>{r.reference_number||'-'}</td><td><span className={'badge '+(r.status==='Processed'?'success':'warning')}>{r.status}</span></td><td>{r.processed_at?new Date(r.processed_at).toLocaleString():'-'}</td></tr>)}</tbody></table></section>
    {show&&<Modal title="Process refund" onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}>
      <label>Return<CustomSelect value={form.returnId} onChange={e=>setForm({...form,returnId:e.target.value})} required><option value="">Select return</option>{returns.filter(r=>r.refund_status!=='Refunded').map(r=><option key={r.id} value={r.id}>{r.return_number}</option>)}</CustomSelect></label>
      <label>Amount<input type="number" min="0" step="0.01" required value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})}/></label>
      <label>Method<CustomSelect value={form.method} onChange={e=>setForm({...form,method:e.target.value})}><option>Cash</option><option>M-Pesa</option><option>Bank transfer</option><option>Card</option></CustomSelect></label>
      <label>Reference<input value={form.referenceNumber} onChange={e=>setForm({...form,referenceNumber:e.target.value})} placeholder="Transaction ref"/></label>
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">Process refund</button></div>
    </form></Modal>}
  </>;
}
function Attendance(){
  const [rows,setRows]=useState([]);
  function load(){api('/attendance').then(setRows)}useEffect(load,[]);
  return <>
    <PageHeader title="Attendance" subtitle="Employee check-in and check-out." action={<button className="primary" onClick={()=>api('/attendance/check-in',{method:'POST'}).then(()=>load())}><Plus size={17}/>Check in</button>}/>
    <section className="table-card"><table><thead><tr><th>Employee</th><th>Date</th><th>Check in</th><th>Check out</th><th>Status</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><strong>{r.employee_name}</strong></td><td>{r.work_date}</td><td>{r.check_in?new Date(r.check_in).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'-'}</td><td>{r.check_out?new Date(r.check_out).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'-'}</td><td><span className={'badge '+(r.status==='Present'?'success':'warning')}>{r.status}</span></td></tr>)}</tbody></table></section>
  </>;
}
function LeaveLetter({application,documentRef,previewScale=1,exporting=false}){
  const date = value => value ? new Date(`${value.slice(0,10)}T00:00:00`).toLocaleDateString('en-KE',{day:'numeric',month:'long',year:'numeric'}) : '—';
  const decisionDate = application.processedAt ? new Date(application.processedAt).toLocaleDateString('en-KE',{day:'numeric',month:'long',year:'numeric'}) : '—';
  return <article ref={documentRef} className="leave-letter-print" style={{zoom:previewScale,height:exporting?'296mm':undefined}}>
    <header className="leave-letter-header">
      <div className="leave-letter-brand"><img src={BRAND_LOGO} alt="Dreams logo"/><div><strong>Dreams</strong><span>Sanitary Panties</span><small>DPP · Dreams Period Panties</small></div></div>
      <div className="leave-letter-company"><strong>DREAM WORLD RECREATION CITY LIMITED</strong><span>P.O.Box 103949-00101</span><span>NAIROBI</span><span>Tel: +254 722 212 212</span><span>Grain Belt Industrial Park along</span><span>The Ruiru Eastern Bypass</span><span>Email: care@dreamsanitary.com</span></div>
    </header>
    <div className="leave-letter-rule"/>
    <div className="leave-letter-watermark" aria-hidden="true"><img src={BRAND_LOGO} alt=""/><span>DREAMS</span><small>SANITARY PANTIES</small></div>
    <section className="leave-letter-body">
      <p className="leave-letter-date">Date: {decisionDate}</p>
      <p>To: <strong>{application.employee_name||'Employee'}</strong></p>
      <p>Employee ID: {application.employeeId}</p>
      <h1>LEAVE {application.status==='Approved'?'APPROVAL':'DECISION'} LETTER</h1>
      <p className="leave-letter-subtitle">Dreams Period Panties (DPP)</p>
      <p>Dear {application.employee_name||'Employee'},</p>
      <p>This letter confirms that your <strong>{application.leave_category||'leave'}</strong> leave request has been <strong>{application.status.toLowerCase()}</strong>.</p>
      <div className="leave-letter-details">
        <div><span>Leave period</span><strong>{date(application.start_date)} to {date(application.end_date)}</strong></div>
        <div><span>Duration</span><strong>{application.days} day{Number(application.days)===1?'':'s'}</strong></div>
        <div><span>Reason provided</span><strong>{application.reason||'Not specified'}</strong></div>
        {application.reviewNote&&<div><span>Review note</span><strong>{application.reviewNote}</strong></div>}
      </div>
      <p>{application.status==='Approved'?'Please coordinate your handover with your supervisor before your leave begins.':'Please speak with your supervisor or Human Resources if you need clarification about this decision.'}</p>
      <p>Kind regards,</p>
      <div className="leave-letter-signature"><strong>{application.processed_by_name||'Authorized Management'}</strong><span>Authorized Management</span><span>Dream World Recreation City Limited</span></div>
      <small>Processed on {application.processedAt?new Date(application.processedAt).toLocaleString('en-KE'):'—'} · Reference {application.id}</small>
    </section>
    <footer className="leave-letter-footer"><span>We give quality and comfort</span></footer>
  </article>;
}
function Leave({permissions=[]}){
  const canReview=permissions.includes('employees.read')||permissions.includes('settings.manage');
  const [rows,setRows]=useState([]);
  const [error,setError]=useState('');const [loading,setLoading]=useState(false);
  async function load(){try{setRows(await api('/leave'))}catch(e){setError(e.message)}}
  useEffect(()=>{load()},[]);
  const [previewScale,setPreviewScale]=useState(1);
  useEffect(()=>{const resize=()=>setPreviewScale(Math.min(1,Math.max(.35,(window.innerWidth-36)/794)));resize();window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize)},[]);
  const [show,setShow]=useState(false);const [form,setForm]=useState({leaveCategory:'Annual',startDate:'',endDate:'',days:1,reason:''});
  const [review,setReview]=useState(null);const [reviewNote,setReviewNote]=useState('');const [documentApplication,setDocumentApplication]=useState(null);
  const [documentBusy,setDocumentBusy]=useState(false);const [isExporting,setIsExporting]=useState(false);const letterRef=useRef(null);
  async function submit(e){e.preventDefault();setLoading(true);setError('');try{await api('/leave',{method:'POST',body:JSON.stringify(form)});setShow(false);setForm({leaveCategory:'Annual',startDate:'',endDate:'',days:1,reason:''});await load()}catch(e){setError(e.message)}finally{setLoading(false)}}
  async function processLeave(e){e.preventDefault();setLoading(true);setError('');try{await api(`/leave/${encodeURIComponent(review.id)}/approve`,{method:'PATCH',body:JSON.stringify({status:review.status,reviewNote})});setReview(null);setReviewNote('');await load()}catch(e){setError(e.message)}finally{setLoading(false)}}
  async function openLetter(application){setError('');setDocumentBusy(true);try{await api(`/leave/${encodeURIComponent(application.id)}/document/view`,{method:'POST'});setDocumentApplication(application)}catch(e){setError(e.message)}finally{setDocumentBusy(false)}}
  async function printLetter(){if(!documentApplication)return;setError('');setDocumentBusy(true);try{await api(`/leave/${encodeURIComponent(documentApplication.id)}/document/print`,{method:'POST'});window.print()}catch(e){setError(e.message)}finally{setDocumentBusy(false)}}
  async function downloadLetter(){if(!documentApplication||!letterRef.current)return;setError('');setDocumentBusy(true);try{await api(`/leave/${encodeURIComponent(documentApplication.id)}/document/download`,{method:'POST'});const {default:downloadPdf}=await import('./leaveLetterPdf.js');setIsExporting(true);await new Promise(resolve=>window.requestAnimationFrame(resolve));await downloadPdf(letterRef.current,`leave-letter-${documentApplication.id}.pdf`)}catch(e){setError(e.message||'Unable to download the leave letter')}finally{setIsExporting(false);setDocumentBusy(false)}}
  return <>
    <PageHeader title="Leave management" subtitle="Submit leave applications, review decisions, and print formal letters." action={<button className="primary" onClick={()=>setShow(true)}><Plus size={17}/>New application</button>}/>
    {error&&!show&&!review&&!documentApplication&&<div className="alert" role="alert">{error}</div>}
    <section className="table-card"><table><thead><tr><th>Employee</th><th>Category</th><th>Start</th><th>End</th><th>Days</th><th>Status</th><th>Processed</th><th>Actions</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><strong>{r.employee_name}</strong></td><td>{r.leave_category}</td><td>{r.start_date}</td><td>{r.end_date}</td><td>{r.days}</td><td><span className={'badge '+(r.status==='Approved'?'success':r.status==='Pending'?'warning':'danger')}>{r.status}</span></td><td>{r.processedAt?`${r.processed_by_name||'Manager'} · ${new Date(r.processedAt).toLocaleString()}`:'—'}</td><td className="leave-actions">{canReview&&r.status==='Pending'&&<><button className="secondary" onClick={()=>{setReview({...r,status:'Approved'});setReviewNote('')}}>Approve</button><button className="secondary" onClick={()=>{setReview({...r,status:'Rejected'});setReviewNote('')}}>Reject</button></>}{['Approved','Rejected'].includes(r.status)&&<button className="secondary" type="button" disabled={documentBusy} onClick={()=>openLetter(r)}>View letter</button>}</td></tr>)}</tbody></table>{!rows.length&&<EmptyTable title="No leave applications"/>}</section>
    {show&&<Modal title="Leave application" onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}>
      {error&&<div className="alert span" role="alert">{error}</div>}
      <label>Category<CustomSelect value={form.leaveCategory} onChange={e=>setForm({...form,leaveCategory:e.target.value})}><option>Annual</option><option>Sick</option><option>Maternity</option><option>Paternity</option><option>Unpaid</option></CustomSelect></label>
      <label>Start date<input type="date" required value={form.startDate} onChange={e=>setForm({...form,startDate:e.target.value})}/></label>
      <label>End date<input type="date" min={form.startDate||undefined} required value={form.endDate} onChange={e=>setForm({...form,endDate:e.target.value})}/></label>
      <label>Days<input type="number" min="1" step="1" required value={form.days} onChange={e=>setForm({...form,days:Number(e.target.value)})}/></label>
      <label className="span">Reason<textarea maxLength="1000" value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})}/></label>
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary" disabled={loading}>{loading?'Submitting…':'Submit'}</button></div>
    </form></Modal>}
    {review&&<Modal title={`${review.status} leave request`} onClose={()=>setReview(null)}><form className="form-grid" onSubmit={processLeave}>
      {error&&<div className="alert span" role="alert">{error}</div>}
      <p className="span">Decision for {review.employee_name}'s {review.leave_category.toLowerCase()} leave, {review.start_date} to {review.end_date}.</p>
      <label className="span">Review note (optional)<textarea maxLength="1000" value={reviewNote} onChange={e=>setReviewNote(e.target.value)}/></label>
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setReview(null)}>Cancel</button><button className="primary" disabled={loading}>{loading?'Saving…':`Confirm ${review.status.toLowerCase()}`}</button></div>
    </form></Modal>}
    {documentApplication&&<Modal title="Leave decision letter" className="leave-preview-modal" onClose={()=>{setDocumentApplication(null);setError('')}}>
      {error&&<div className="alert" role="alert">{error}</div>}
      <div className="leave-preview-actions">
        <button className="secondary" type="button" disabled={documentBusy} onClick={downloadLetter}>{documentBusy?'Preparing…':'Download PDF'}</button>
        <button className="primary" type="button" disabled={documentBusy} onClick={printLetter}>{documentBusy?'Preparing…':'Print'}</button>
      </div>
      <div className={`leave-letter-preview${isExporting?' exporting':''}`}><LeaveLetter application={documentApplication} documentRef={letterRef} previewScale={isExporting?1:previewScale} exporting={isExporting}/></div>
    </Modal>}
  </>;
}
function Pricing(){
  const [products,setProducts]=useState([]);const [customers,setCustomers]=useState([]);const [history,setHistory]=useState([]);const [pricing,setPricing]=useState([]);
  useEffect(()=>{Promise.all([api('/products'),api('/customers'),api('/price-history'),api('/customer-pricing')]).then(([p,c,h,pr])=>{setProducts(p);setCustomers(c);setHistory(h);setPricing(pr);})},[]);
  const [show,setShow]=useState(false);const [form,setForm]=useState({customerId:'',productId:'',priceType:'retail',price:'',effectiveFrom:'',effectiveTo:''});
  async function submit(e){e.preventDefault();await api('/customer-pricing',{method:'POST',body:JSON.stringify(form)});setShow(false);setForm({customerId:'',productId:'',priceType:'retail',price:'',effectiveFrom:'',effectiveTo:''});loadPricing();}
  function loadPricing(){api('/customer-pricing').then(setPricing)}
  return <>
    <PageHeader title="Pricing management" subtitle="Customer-specific pricing and price history." action={<button className="primary" onClick={()=>setShow(true)}><Plus size={17}/>Customer price</button>}/>
    <section className="kpis"><article><span>Products</span><strong>{products.length}</strong></article><article><span>Price history entries</span><strong>{history.length}</strong></article><article><span>Customer price rules</span><strong>{pricing.length}</strong></article></section>
    <section className="table-card"><table><thead><tr><th>Customer</th><th>Product</th><th>Price type</th><th>Price</th><th>Effective from</th><th>Effective to</th></tr></thead><tbody>{pricing.map(p=><tr key={p.id}><td>{p.customer_name}</td><td>{p.product_name}</td><td>{p.price_type}</td><td>KSh {Number(p.price).toLocaleString()}</td><td>{p.effective_from}</td><td>{p.effective_to||'-'}</td></tr>)}</tbody></table></section>
    {show&&<Modal title="Customer-specific price" onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}>
      <label>Customer<CustomSelect value={form.customerId} onChange={e=>setForm({...form,customerId:e.target.value})} required><option value="">Select customer</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</CustomSelect></label>
      <label>Product<CustomSelect value={form.productId} onChange={e=>setForm({...form,productId:e.target.value})} required><option value="">Select product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</CustomSelect></label>
      <label>Price type<CustomSelect value={form.priceType} onChange={e=>setForm({...form,priceType:e.target.value})}><option>retail</option><option>wholesale</option></CustomSelect></label>
      <label>Price<input type="number" min="0" step="0.01" required value={form.price} onChange={e=>setForm({...form,price:e.target.value})}/></label>
      <label>Effective from<input type="date" value={form.effectiveFrom} onChange={e=>setForm({...form,effectiveFrom:e.target.value})}/></label>
      <label>Effective to<input type="date" value={form.effectiveTo} onChange={e=>setForm({...form,effectiveTo:e.target.value})}/></label>
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">Save price</button></div>
    </form></Modal>}
  </>;
}
function Projects(){
  const [rows,setRows]=useState([]);const [users,setUsers]=useState([]);const [showArchived,setShowArchived]=useState(false);const [message,setMessage]=useState('');const [isError,setIsError]=useState(false);
  function load(){Promise.all([api(`/projects${showArchived?'?includeArchived=true':''}`),api('/users')]).then(([p,u])=>{setRows(p);setUsers(u);}).catch(e=>{setMessage(e.message);setIsError(true)})}useEffect(()=>{load()},[showArchived]);
  const [show,setShow]=useState(false);const [editing,setEditing]=useState(null);const [form,setForm]=useState({name:'',description:'',startDate:'',endDate:'',status:'Active'});
  function openEditor(project=null){setEditing(project);setForm(project?{name:project.name,description:project.description||'',startDate:project.start_date||'',endDate:project.end_date||'',status:project.status||'Active'}:{name:'',description:'',startDate:'',endDate:'',status:'Active'});setShow(true)}
  async function submit(e){e.preventDefault();try{await api(editing?`/projects/${editing.id}`:'/projects',{method:editing?'PATCH':'POST',body:JSON.stringify(form)});setShow(false);setEditing(null);setMessage(editing?'Project updated.':'Project created.');setIsError(false);await load()}catch(error){setMessage(error.message);setIsError(true)}}
  async function assign(pid){const eid=prompt('Employee ID to assign:');if(eid)await api(`/projects/${pid}/assign`,{method:'POST',body:JSON.stringify({employeeId:eid})}).then(load);}
  async function toggleArchive(project){const archived=!project.archivedAt;if(archived&&!confirm(`Archive project "${project.name}"?`))return;try{await setArchived('project',project.id,archived);setMessage(archived?'Project archived.':'Project restored.');setIsError(false);await load()}catch(error){setMessage(error.message);setIsError(true)}}
  return <>
    <PageHeader title="Projects" subtitle="Company projects and assignments." action={<button className="primary" onClick={()=>openEditor()}><Plus size={17}/>New project</button>}/>
    {message&&<div className={isError?'alert':'success-message'} role="status">{message}</div>}
    <ArchiveToggle showArchived={showArchived} onChange={setShowArchived}/>
    <section className="table-card"><table><thead><tr><th>Project</th><th>Description</th><th>Status</th><th>Start</th><th>End</th><th>Team</th><th>Actions</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><strong>{r.name}</strong>{r.archivedAt&&<small>Archived</small>}</td><td>{r.description||'-'}</td><td><span className={'badge '+(r.status==='Active'?'success':'warning')}>{r.status}</span></td><td>{r.start_date||'-'}</td><td>{r.end_date||'-'}</td><td>{(r.members||[]).map(id=>users.find(user=>user.id===id)?.name||id).join(', ')||'—'}</td><td className="record-actions">{!r.archivedAt&&<><button className="secondary" onClick={()=>openEditor(r)}><Edit3 size={15}/>Edit</button><button className="secondary" onClick={()=>assign(r.id)}>Assign employee</button></>}<button className="secondary" onClick={()=>toggleArchive(r)}>{r.archivedAt?'Restore':'Archive'}</button></td></tr>)}</tbody></table>{!rows.length&&<EmptyTable title={showArchived?'No archived projects':'No projects found'}/>}</section>
    {show&&<Modal title={editing?'Edit project':'New project'} onClose={()=>setShow(false)}><form className="form-grid" onSubmit={submit}>
      <label>Project name<input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
      <label>Description<textarea value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
      <label>Start date<input type="date" value={form.startDate} onChange={e=>setForm({...form,startDate:e.target.value})}/></label>
      <label>End date<input type="date" value={form.endDate} onChange={e=>setForm({...form,endDate:e.target.value})}/></label>
      {editing&&<label>Status<CustomSelect value={form.status} onChange={e=>setForm({...form,status:e.target.value})}>{['Active','On hold','Completed','Cancelled'].map(status=><option key={status}>{status}</option>)}</CustomSelect></label>}
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setShow(false)}>Cancel</button><button className="primary">{editing?'Save project':'Create project'}</button></div>
    </form></Modal>}
  </>;
}
function RolePermissions(){
  const [role,setRole]=useState('Sales Employee');const [rows,setRows]=useState([]);const [message,setMessage]=useState('');const [busy,setBusy]=useState('');
  const roles=['Managing Director','Shareholder-Director','System Administrator','Operations Manager','Warehouse Manager','Warehouse Employee','Sales Employee','Finance Officer','HR Officer','Marketing Officer','Department Manager'];
  const currentUser=JSON.parse(localStorage.getItem('dreams_user')||'{}');
  const canChange=['System Administrator','Managing Director','Shareholder-Director'].includes(currentUser.role);
  function load(){api(`/role-permissions?role=${encodeURIComponent(role)}`).then(setRows).catch(e=>setMessage(e.message))}
  useEffect(load,[role]);
  async function toggle(permission,enabled){
    setBusy(permission);setMessage('');
    try{const row=await api('/role-permissions',{method:'POST',body:JSON.stringify({role,permission,enabled})});setRows(current=>current.map(item=>item.permission===permission?{...item,enabled:row.enabled,configured:true}:item));}
    catch(e){setMessage(e.message)}
    finally{setBusy('')}
  }
  const protectedRole=role==='System Administrator';
  return <>
    <PageHeader title="Roles and access" subtitle="Choose the system areas each role can open. Changes apply immediately to menus and APIs."/>
    {message&&<div className="alert" role="status">{message}</div>}
    <section className="card access-settings"><label>Role<CustomSelect value={role} onChange={e=>setRole(e.target.value)}>{roles.map(value=><option key={value}>{value}</option>)}</CustomSelect></label>    {protectedRole&&<p>The System Administrator retains full access so the system can always be administered.</p>}{!canChange&&<p>Only a System Administrator, Managing Director, or Shareholder-Director can change role access.</p>}</section>
    <section className="table-card"><table><thead><tr><th>System area</th><th>Permission code</th><th>Access</th></tr></thead><tbody>{rows.map(row=><tr key={row.permission}><td>{row.permission.split('.')[0].replace(/[-_]/g,' ').replace(/\b\w/g,char=>char.toUpperCase())}</td><td><code>{row.permission}</code></td><td><label className="permission-toggle"><input type="checkbox" checked={row.enabled} disabled={!canChange||protectedRole||busy===row.permission} onChange={e=>toggle(row.permission,e.target.checked)}/>{busy===row.permission?'Saving…':row.enabled?'Allowed':'Blocked'}</label></td></tr>)}</tbody></table></section>
  </>;
}
function SystemSettings(){
  const [locations,setLocations]=useState([]);const [products,setProducts]=useState([]);const [cartons,setCartons]=useState([]);
  const [methods,setMethods]=useState([]);const [company,setCompany]=useState({name:'Dreams Sanitary Panties',phone:'',email:'',address:''});const [expiryHours,setExpiryHours]=useState('24');const [newMethod,setNewMethod]=useState('');const [message,setMessage]=useState('');const [isError,setIsError]=useState(false);
  const [emailSettings,setEmailSettings]=useState({configured:false,sender:''});const [canManage,setCanManage]=useState(false);
  const [resetConfirmation,setResetConfirmation]=useState('');const [resetBusy,setResetBusy]=useState(false);
  const [productModal,setProductModal]=useState(false);const [editingProduct,setEditingProduct]=useState(null);const [productForm,setProductForm]=useState({code:'',name:'',size:'',retailPrice:'',wholesalePrice:'',reorderLevel:'0'});
  const [locationModal,setLocationModal]=useState(false);const [editingLocation,setEditingLocation]=useState(null);const [locationForm,setLocationForm]=useState({code:'',name:''});
  const [cartonModal,setCartonModal]=useState(false);const [editingCarton,setEditingCarton]=useState(null);const [cartonForm,setCartonForm]=useState({code:'',name:'',price:'',items:[{productId:'',quantity:'24'}]});
  const cartonPackTotal=cartonForm.items.reduce((sum,item)=>sum+Number(item.quantity||0),0);
  const navigate=useNavigate();
  function load(){Promise.all([api('/locations'),api('/products'),api('/cartons'),api('/payment-methods?includeInactive=true'),api('/company-profile'),api('/reservation-policy'),api('/email-settings')]).then(([l,p,c,m,cp,rp,mail])=>{setLocations(l);setProducts(p);setCartons(c);setMethods(m);setCompany(cp);setExpiryHours(rp.expiryHours===null?'':String(rp.expiryHours));setEmailSettings(mail)}).catch(e=>{setIsError(true);setMessage(e.message)})}
  useEffect(load,[]);
  useEffect(()=>{api('/me/permissions').then(permissions=>setCanManage(permissions.includes('settings.manage'))).catch(e=>{setIsError(true);setMessage(e.message)})},[]);
  async function saveCompany(e){e.preventDefault();try{const profile=await api('/company-profile',{method:'PATCH',body:JSON.stringify(company)});setCompany(profile);setIsError(false);setMessage('Company receipt details saved.')}catch(e){setIsError(true);setMessage(e.message)}}
  async function addMethod(e){e.preventDefault();try{const method=await api('/payment-methods',{method:'POST',body:JSON.stringify({name:newMethod})});setMethods(x=>[...x,method]);setNewMethod('');setIsError(false);setMessage('Payment method added.')}catch(e){setIsError(true);setMessage(e.message)}}
  async function saveReservationPolicy(e){e.preventDefault();try{await api('/reservation-policy',{method:'PATCH',body:JSON.stringify({expiryHours:expiryHours===''?null:Number(expiryHours)})});setIsError(false);setMessage('Reservation policy saved.')}catch(e){setIsError(true);setMessage(e.message)}}
  function openProduct(product=null){setEditingProduct(product);setProductForm(product?{code:product.code,name:product.name,size:product.size||'',retailPrice:String(product.retail_price),wholesalePrice:String(product.wholesale_price),reorderLevel:String(product.reorder_level||0)}:{code:'',name:'',size:'',retailPrice:'',wholesalePrice:'',reorderLevel:'0'});setProductModal(true)}
  async function saveProduct(e){e.preventDefault();try{const saved=await api(editingProduct?`/products/${editingProduct.id}`:'/products',{method:editingProduct?'PATCH':'POST',body:JSON.stringify(productForm)});setProducts(current=>editingProduct?current.map(item=>item.id===saved.id?saved:item):[...current,saved]);setProductModal(false);setMessage(editingProduct?'Product and prices updated.':'Product added.');setIsError(false)}catch(e){setMessage(e.message);setIsError(true)}}
  function openLocation(location=null){setEditingLocation(location);setLocationForm(location?{code:location.code,name:location.name}:{code:'',name:''});setLocationModal(true)}
  async function saveLocation(e){e.preventDefault();try{const saved=await api(editingLocation?`/locations/${editingLocation.id}`:'/locations',{method:editingLocation?'PATCH':'POST',body:JSON.stringify(locationForm)});setLocations(current=>editingLocation?current.map(item=>item.id===saved.id?saved:item):[...current,saved]);setLocationModal(false);setMessage(editingLocation?'Business location updated.':'Business location added.');setIsError(false)}catch(e){setMessage(e.message);setIsError(true)}}
  function openCarton(carton=null){setEditingCarton(carton);setCartonForm(carton?{code:carton.code,name:carton.name,price:String(carton.price),items:[{productId:carton.items[0]?.productId||'',quantity:'24'}]}:{code:'',name:'',price:'',items:[{productId:'',quantity:'24'}]});setCartonModal(true)}
  async function saveCarton(e){e.preventDefault();try{const saved=await api(editingCarton?`/cartons/${editingCarton.id}`:'/cartons',{method:editingCarton?'PATCH':'POST',body:JSON.stringify({...cartonForm,price:Number(cartonForm.price),items:cartonForm.items.map(item=>({...item,quantity:Number(item.quantity)}))})});setCartons(current=>editingCarton?current.map(item=>item.id===saved.id?saved:item):[...current,saved]);setCartonModal(false);setMessage(editingCarton?'Carton configuration updated.':'Carton configuration added.');setIsError(false)}catch(e){setMessage(e.message);setIsError(true)}}
  async function toggleMethod(method){try{const updated=await api(`/payment-methods/${method.id}`,{method:'PATCH',body:JSON.stringify({active:!method.active})});setMethods(current=>current.map(item=>item.id===updated.id?updated:item));setIsError(false);setMessage(`${updated.name} ${updated.active?'enabled':'disabled'}.`)}catch(e){setMessage(e.message);setIsError(true)}}
  async function resetSystemData(e){e.preventDefault();setResetBusy(true);setIsError(false);setMessage('');try{const result=await api('/admin/reset-data',{method:'POST',body:JSON.stringify({confirmation:resetConfirmation})});setResetConfirmation('');setMessage(result.message);load()}catch(e){setMessage(e.message);setIsError(true)}finally{setResetBusy(false)}}
  return <><PageHeader title="System settings" subtitle="Configure the company, products, prices, locations, users, roles and system-wide policies." action={<button className="secondary" onClick={()=>navigate('/role-permissions')}>Roles and access</button>}/>
    {message&&<div className={isError?'alert':'success-message'}>{message}</div>}
    <div className="settings-shortcuts"><button className="secondary" onClick={()=>navigate('/employees')}><UsersIcon size={16}/>System users</button><button className="secondary" onClick={()=>navigate('/role-permissions')}><Settings size={16}/>Role access</button><button className="secondary" onClick={()=>navigate('/pricing')}><CreditCard size={16}/>Customer prices</button></div>
    <div className="settings-grid">
      <section className="card"><header><h3>Business profile and location</h3></header>{canManage?<form className="settings-form" onSubmit={saveCompany}><label>Company name<input required value={company.name} onChange={e=>setCompany({...company,name:e.target.value})}/></label><label>Phone<input value={company.phone} onChange={e=>setCompany({...company,phone:e.target.value})}/></label><label>Email<input type="email" value={company.email} onChange={e=>setCompany({...company,email:e.target.value})}/></label><label>Head office address<input value={company.address} onChange={e=>setCompany({...company,address:e.target.value})}/></label><button className="primary">Save business profile</button></form>:<p>{company.name}<br/>{company.phone}<br/>{company.email}<br/>{company.address}</p>}</section>
      <section className="card"><header><h3>Payment methods</h3></header>{methods.map(method=><div className="setting-row" key={method.id}><span className="setting-icon"><CreditCard/></span><div><strong>{method.name}</strong><small>{method.active?'Active':'Inactive'} · manually recorded unless verified by integration</small></div>{canManage&&<button className="secondary" onClick={()=>toggleMethod(method)}>{method.active?'Disable':'Enable'}</button>}</div>)}{canManage&&<form className="settings-form" onSubmit={addMethod}><label>Add configurable method<input required value={newMethod} onChange={e=>setNewMethod(e.target.value)} placeholder="e.g. Cheque"/></label><button className="secondary">Add payment method</button></form>}</section>
      <section className="card"><header><h3>Announcement and task email delivery</h3><span className={`badge ${emailSettings.configured?'success':'warning'}`}>{emailSettings.configured?'Configured':'Needs setup'}</span></header><p>{emailSettings.configured?`SMTP email is enabled${emailSettings.sender?` from ${emailSettings.sender}`:''}.`:'Off-device announcement and task emails require SMTP configuration. In-app notifications remain available.'}</p><small>Set SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS and SMTP_FROM in the server .env file, then restart the backend. See .env.example. Passwords are not stored in business data.</small></section>
      <section className="card"><header><h3>Stock reservation policy</h3></header>{canManage?<form className="settings-form" onSubmit={saveReservationPolicy}><label>Release unpaid reservations after hours<input type="number" min="1" max="720" value={expiryHours} onChange={e=>setExpiryHours(e.target.value)} placeholder="Leave blank to disable expiry"/></label><small>Cancelled reservations release immediately; paid reservations remain reserved until fulfilment.</small><button className="primary">Save reservation policy</button></form>:<p>{expiryHours?`Unpaid reservations expire after ${expiryHours} hours.`:'Unpaid reservations do not expire automatically.'}</p>}</section>
    </div>
    <div className="settings-grid">
      <section className="card"><header><h3>Business locations</h3>{canManage&&<button className="secondary" onClick={()=>openLocation()}><Plus size={15}/>Add location</button>}</header>{locations.map(location=><div className="setting-row" key={location.id}><span className="setting-icon"><Warehouse/></span><div><strong>{location.name}</strong><small>{location.code}</small></div>{canManage&&<button className="secondary" onClick={()=>openLocation(location)}><Edit3 size={15}/>Edit</button>}</div>)}</section>
      <section className="card"><header><h3>Product catalogue and prices</h3>{canManage&&<button className="secondary" onClick={()=>openProduct()}><Plus size={15}/>Add product</button>}</header>{products.map(product=><div className="setting-row" key={product.id}><span className="setting-icon"><Package/></span><div><strong>{product.name}</strong><small>{product.code} · KSh {Number(product.retail_price).toLocaleString()} retail · KSh {Number(product.wholesale_price).toLocaleString()} wholesale</small></div>{canManage&&<button className="secondary" onClick={()=>openProduct(product)}><Edit3 size={15}/>Edit</button>}</div>)}<button className="text-button" onClick={()=>navigate('/pricing')}>Manage customer-specific prices</button></section>
      <section className="card"><header><h3>Carton configurations</h3>{canManage&&<button className="secondary" onClick={()=>openCarton()}><Plus size={15}/>Add carton</button>}</header>{cartons.map(carton=><div className="setting-row" key={carton.id}><span className="setting-icon"><Package/></span><div><strong>{carton.name}</strong><small>{carton.code} · KSh {Number(carton.price).toLocaleString()} · 24 packs of {products.find(product=>product.id===carton.items?.[0]?.productId)?.name||'product'}</small></div>{canManage&&<button className="secondary" onClick={()=>openCarton(carton)}><Edit3 size={15}/>Edit</button>}</div>)}</section>
    </div>
    {JSON.parse(localStorage.getItem('dreams_user')||'{}').role==='System Administrator'&&<section className="card"><header><h3>Reset all system data</h3></header><p>This permanently clears business records, locations, products, inventory, user accounts, uploaded documents, and audit history. The System Administrator login is preserved. Recreate the Office location before making sales.</p><form className="settings-form" onSubmit={resetSystemData}><label>Type DELETE ALL DATA to confirm<input autoComplete="off" value={resetConfirmation} onChange={e=>setResetConfirmation(e.target.value)}/></label><button className="primary" disabled={resetBusy||resetConfirmation!=='DELETE ALL DATA'}>{resetBusy?'Resetting…':'Clear all system data'}</button></form></section>}
    {productModal&&<Modal title={editingProduct?'Edit product and prices':'Add product'} onClose={()=>setProductModal(false)}><form className="form-grid" onSubmit={saveProduct}>
      <label>Product code<input required value={productForm.code} onChange={e=>setProductForm({...productForm,code:e.target.value})}/></label><label>Product name<input required value={productForm.name} onChange={e=>setProductForm({...productForm,name:e.target.value})}/></label>
      <label>Size<input value={productForm.size} onChange={e=>setProductForm({...productForm,size:e.target.value})}/></label><label>Reorder level<input type="number" min="0" step="1" value={productForm.reorderLevel} onChange={e=>setProductForm({...productForm,reorderLevel:e.target.value})}/></label>
      <label>Retail price<input type="number" min="0" step="0.01" required value={productForm.retailPrice} onChange={e=>setProductForm({...productForm,retailPrice:e.target.value})}/></label><label>Wholesale price<input type="number" min="0" step="0.01" required value={productForm.wholesalePrice} onChange={e=>setProductForm({...productForm,wholesalePrice:e.target.value})}/></label>
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setProductModal(false)}>Cancel</button><button className="primary">Save product</button></div>
    </form></Modal>}
    {locationModal&&<Modal title={editingLocation?'Edit business location':'Add business location'} onClose={()=>setLocationModal(false)}><form className="form-grid" onSubmit={saveLocation}><label>Location code<input required value={locationForm.code} onChange={e=>setLocationForm({...locationForm,code:e.target.value})}/></label><label>Location name<input required value={locationForm.name} onChange={e=>setLocationForm({...locationForm,name:e.target.value})}/></label><div className="form-actions span"><button type="button" className="secondary" onClick={()=>setLocationModal(false)}>Cancel</button><button className="primary">Save location</button></div></form></Modal>}
    {cartonModal&&<Modal title={editingCarton?'Edit carton configuration':'Add carton configuration'} onClose={()=>setCartonModal(false)}><form className="form-grid" onSubmit={saveCarton}>
      <label>Carton code<input required value={cartonForm.code} onChange={e=>setCartonForm({...cartonForm,code:e.target.value})}/></label><label>Carton name<input required value={cartonForm.name} onChange={e=>setCartonForm({...cartonForm,name:e.target.value})}/></label><label className="span">Selling price<input type="number" min="0" step="0.01" required value={cartonForm.price} onChange={e=>setCartonForm({...cartonForm,price:e.target.value})}/></label>
      <div className="span carton-parts"><strong>Product in this carton (24 packs)</strong><div className="carton-part"><CustomSelect required value={cartonForm.items[0]?.productId||''} onChange={e=>setCartonForm(current=>({...current,items:[{productId:e.target.value,quantity:'24'}]}))}><option value="">Select product</option>{products.map(product=><option key={product.id} value={product.id}>{product.name}</option>)}</CustomSelect><span>24 packs</span></div><small>A tracked carton contains 24 packs of one product. Stock in cartons and loose packs separately in Inventory.</small></div>
      <div className="form-actions span"><button type="button" className="secondary" onClick={()=>setCartonModal(false)}>Cancel</button><button className="primary" disabled={cartonPackTotal!==24}>Save 24-pack carton</button></div>
    </form></Modal>}
  </>;
}

function PermissionGate({permissions,permission,children}){
  return permissions.includes(permission)?children:<section className="alert" role="alert">Your role does not have access to this system area. Ask an administrator to review your permissions.</section>;
}
function App(){
  const [user,setUser]=useState(()=>JSON.parse(localStorage.getItem('dreams_user')||'null'));
  const [permissions,setPermissions]=useState(null);
  useEffect(()=>{
    let active=true;
    if(!user||!getToken()){setPermissions([]);return()=>{active=false}}
    setPermissions(null);
    api('/me/permissions').then(value=>{if(active)setPermissions(value)}).catch(()=>{
      if(active){localStorage.removeItem('dreams_token');localStorage.removeItem('dreams_user');setUser(null);setPermissions([])}
    });
    return()=>{active=false};
  },[user?.id,user?.role]);
  useEffect(()=>{
    if(!user||!getToken())return;
    let active=true;
    const controller=new AbortController();
    async function listenForDatabaseDeletions(){
      while(active){
        try{
          const response=await fetch(`${API}/database/changes`,{
            headers:{Authorization:`Bearer ${getToken()}`},
            signal:controller.signal
          });
          if(!response.ok)throw new Error(`Database change stream failed (${response.status})`);
          if(!response.body)throw new Error('Database change stream is not supported by this browser');
          const reader=response.body.getReader();
          const decoder=new TextDecoder();
          let buffer='';
          while(active){
            const {value,done}=await reader.read();
            if(done)break;
            buffer+=decoder.decode(value,{stream:true});
            const events=buffer.split(/\r?\n\r?\n/);
            buffer=events.pop()||'';
            for(const event of events){
              if(event.split(/\r?\n/).some(line=>line.trim()==='event: deletion')){
                window.location.reload();
                return;
              }
            }
          }
        }catch(error){
          if(!active||error.name==='AbortError')return;
          console.error('Database deletion updates are unavailable:',error);
        }
        await new Promise(resolve=>setTimeout(resolve,3000));
      }
    }
    listenForDatabaseDeletions();
    return()=>{active=false;controller.abort()};
  },[user?.id]);
  const routes=[
    ['/', 'dashboard.read', <Dashboard/>],['/pos','pos.use',<POS/>],['/inventory','inventory.read',<Inventory/>],
    ['/transfers','transfers.read',<Transfers/>],['/orders','orders.read',<Orders/>],['/customers','customers.read',<Customers/>],
    ['/finance','finance.read',<Finance/>],['/accounting','finance.read',<Accounting/>],['/employees','employees.read',<Employees/>],['/calendar','calendar.read',<Calendar/>],
    ['/tasks','tasks.read',<Tasks/>],['/announcements','announcements.read',<Announcements api={api}/>],['/messages','announcements.read',<Messages api={api}/>],['/documents','documents.read',<Documents/>],
    ['/reports','reports.read',<Reports/>],['/receipts','receipts.read',<Receipts/>],['/audit','settings.manage',<AuditControls/>],
    ['/stock-adjustments','stock-adjustments.read',<StockAdjustments/>],
    ['/stocktaking','stocktaking.read',<Stocktaking/>],['/returns','finance.read',<Returns/>],['/refunds','finance.read',<Refunds/>],
    ['/attendance','attendance.read',<Attendance/>],['/leave','leave.read',<Leave permissions={permissions}/>],['/pricing','pricing.read',<Pricing/>],
    ['/projects','projects.read',<Projects/>],['/role-permissions','settings.manage',<RolePermissions/>],['/settings','settings.manage',<SystemSettings/>]
  ];
  return <BrowserRouter>
    <Routes>
      <Route path="/login" element={!getToken()?<Login setUser={setUser}/>:<Navigate to="/"/>}/>
      <Route path="*" element={getToken()&&user?(permissions===null?<main className="content">Loading your access profile…</main>:<Shell user={user} setUser={setUser} permissions={permissions}>
        <Routes>{routes.map(([path,permission,component])=><Route key={path} path={path} element={<PermissionGate permissions={permissions} permission={permission}>{component}</PermissionGate>}/>)}<Route path="*" element={<Navigate to="/"/>}/></Routes>
      </Shell>):<Navigate to="/login"/>}/>
    </Routes>
  </BrowserRouter>;
}
createRoot(document.getElementById('root')).render(<App />);
