var CATS={
  compute:{name:'算力成本',color:'var(--cost-compute)',bg:'var(--cost-compute-bg)'},
  client:{name:'客户洽谈',color:'var(--cost-client)',bg:'var(--cost-client-bg)'},
  outsource:{name:'外包服务',color:'var(--cost-outsource)',bg:'var(--cost-outsource-bg)'},
  travel:{name:'差旅交通',color:'var(--cost-travel)',bg:'var(--cost-travel-bg)'},
  software:{name:'软件订阅',color:'var(--cost-software)',bg:'var(--cost-software-bg)'},
  other:{name:'其他支出',color:'var(--cost-other)',bg:'var(--cost-other-bg)'}
};
var PALETTE=['--cost-compute','--cost-client','--cost-outsource','--cost-travel','--cost-software','--cost-other'];
var state={projects:[],entries:[]},currentProject=null;
function uid(){return 'x'+Date.now().toString(36)+Math.random().toString(36).slice(2,6)}
function fmt(n){return '¥'+Number(n).toLocaleString('zh-CN',{maximumFractionDigits:2})}
function fmt2(n){return '¥'+Number(n).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function projOf(id){return state.projects.find(function(p){return p.id===id})}
function entriesOf(id){return state.entries.filter(function(e){return e.projectId===id})}
function sum(arr){return arr.reduce(function(a,e){return a+Number(e.amount||0)},0)}
function byCat(arr){var m={};arr.forEach(function(e){m[e.cat]=(m[e.cat]||0)+Number(e.amount||0)});return m}
function icon(n){
  var p={cpu:'<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/>',
    users:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/>',
    wallet:'<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>',
    layers:'<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>'}[n]||'<circle cx="12" cy="12" r="9"/>';
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+p+'</svg>';
}
function toast(msg){var t=document.getElementById('toast');t.textContent=msg;t.classList.add('show');clearTimeout(t._t);t._t=setTimeout(function(){t.classList.remove('show')},2200)}

/* ==================== count up (with fallback) ==================== */
var counterRevision=new WeakMap();
function countUp(el,target,fmtFn,dur){
  var revision=(counterRevision.get(el)||0)+1;
  counterRevision.set(el,revision);
  if (reduceMotion || !target) { el.textContent=fmtFn(target); return }
  dur=dur||900;var start=performance.now(),done=false;
  function tick(now){
    if(!el.isConnected||counterRevision.get(el)!==revision)return;
    var p=Math.min(1,(now-start)/dur),e=1-Math.pow(1-p,3);
    el.textContent=fmtFn(target*e);
    if(p<1)requestAnimationFrame(tick);else done=true;
  }
  requestAnimationFrame(tick);
  setTimeout(function(){if(!done&&el.isConnected&&counterRevision.get(el)===revision){el.textContent=fmtFn(target);done=true}},dur+120);
}

/* ==================== ECharts loader (CDN -> local -> SVG fallback) ==================== */
var chartReady=null;
function ensureChart(cb){
  if(window.echarts){cb(true);return}
  if(chartReady){chartReady.then(cb);return}
  chartReady=new Promise(function(resolve){
    function loadSrc(src,next){
      var s=document.createElement('script');s.src=src;
      s.onload=function(){resolve(true)};
      s.onerror=function(){if(next)loadSrc(next,null);else resolve(false)};
      document.head.appendChild(s);
    }
    loadSrc('./echarts.min.js',null);
  });
  chartReady.then(cb);
}
var donutInstance=null,chartRevision=0;
window.addEventListener('resize',function(){donutInstance?.resize()});
function disposeDonut(){if(donutInstance){try{donutInstance.dispose()}catch(e){}donutInstance=null}}

/* ==================== KPI ==================== */
function renderKpis(){
  var es=state.entries,total=sum(es),mc=byCat(es);
  var client=mc.client||0;
  var budget=state.projects.reduce(function(a,p){return a+Number(p.budget||0)},0);
  var budgetedTotal=sum(es.filter(function(e){return projOf(e.projectId)?.budget>0}));
  var rate=budget?Math.round(budgetedTotal/budget*100):0;
  var usage=snapshot.summary;
  var defs=[
    {label:'已记录支出',val:total,foot:'人民币 · '+es.length+' 笔',color:'var(--forest)',bg:'var(--forest-soft)',ic:'wallet'},
    {label:'模型用量',val:usage?.eventCount,foot:usage ? fmtCount(usage.unpricedEventCount)+' 条待计价' : snapshot.usageError ? '暂时无法读取' : '正在读取',color:'var(--cost-compute)',bg:'var(--cost-compute-bg)',ic:'cpu',format:fmtCount},
    {label:'客户洽谈',val:client,foot:fmtCount(total?Math.round(client/total*100):0)+'% 的已记录支出',color:'var(--cost-client)',bg:'var(--cost-client-bg)',ic:'users'},
    {label:'预算执行',val:budget?rate:null,foot:budget?fmt(budget)+' · 已设预算的项目':'可在项目账单设置',color:rate>90?'var(--red)':'var(--cost-software)',bg:rate>90?'var(--red-soft)':'var(--cost-software-bg)',ic:'layers',format:function(v){return Math.round(v)+'%'}}
  ];
  var box=document.getElementById('kpis');
  box.innerHTML=defs.map(function(k){
    return '<div class="kpi" style="--accent:'+k.color+';--icon-bg:'+k.bg+'">'+
      '<div class="kpi-top"><span class="kpi-label">'+k.label+'</span><span class="kpi-icon">'+icon(k.ic)+'</span></div>'+
      '<div class="kpi-value num">0</div><div class="kpi-foot">'+k.foot+'</div></div>';
  }).join('');
  box.querySelectorAll('.kpi-value').forEach(function(el,i){
    var k=defs[i];
    if(k.val==null){el.textContent='—';return}
    countUp(el,k.val,k.format||fmt,780+i*65);
  });
}

/* ==================== project list ==================== */
function renderProjList(){
  var box=document.getElementById('projList');
  if(!state.projects.length){box.innerHTML='<div class="empty">暂无项目</div>';return}
  box.innerHTML=state.projects.map(function(p){
    var s=sum(entriesOf(p.id)),pct=p.budget?Math.min(100,Math.round(s/p.budget*100)):0;
    var over=p.budget>0&&s>p.budget,col=over?'var(--red)':p.color,sel=p.id===currentProject;
    return '<button type="button" class="proj'+(sel?' sel':'')+'" aria-pressed="'+sel+'" data-proj="'+esc(p.id)+'">'+
      '<span class="proj-dot" style="background:'+col+'"></span>'+
      '<div><div class="proj-name">'+esc(p.name)+'</div><div class="proj-meta">'+esc([p.code,p.budget?'预算 '+fmt(p.budget):'未设预算'].filter(Boolean).join(' · '))+'</div>'+
      '<div class="proj-bar"><i data-w="'+pct+'" style="background:'+col+'"></i></div></div>'+
      '<div class="proj-amt num">'+fmt(s)+'<small>'+(over?'<span style="color:var(--red)">超预算 '+fmt(s-p.budget)+'</span>':p.budget?'已用 '+pct+'%':'已记录支出')+'</small></div></button>';
  }).join('');
  setTimeout(function(){box.querySelectorAll('.proj-bar i').forEach(function(i){i.style.width=i.dataset.w+'%'})},120);
  box.querySelectorAll('[data-proj]').forEach(function(el){
    el.addEventListener('click',function(){
      currentProject=el.dataset.proj;
      box.querySelectorAll('.proj').forEach(function(x){x.classList.toggle('sel',x===el);x.setAttribute('aria-pressed',String(x===el))});
      renderBill();document.getElementById('bills').scrollIntoView({behavior:reduceMotion?'instant':'smooth',block:'start'});
    });
  });
}

/* ==================== donut: ECharts dynamic doughnut ==================== */
function renderDonut(){
  var m=byCat(state.entries),total=sum(state.entries);
  var items=Object.keys(CATS).filter(function(k){return m[k]}).map(function(k){
    return {name:CATS[k].name,value:m[k],color:CATS[k].color};
  });
  var legend=document.getElementById('donutLegend'),centerVal=document.getElementById('donutTotal'),centerLbl=document.getElementById('donutLabel');
  legend.innerHTML=items.map(function(it,i){
    return '<div class="legend-row" data-i="'+i+'" style="animation-delay:'+(i*70)+'ms">'+
      '<span class="legend-sw" style="background:'+it.color+'"></span><span class="name">'+it.name+'</span>'+
      '<span class="val num">'+fmt(it.value)+'</span><span class="pct num">'+Math.round(it.value/total*100)+'%</span></div>';
  }).join('');
  countUp(centerVal,total,function(v){return fmt(v)},1000);
  centerLbl.textContent='总支出';
  disposeDonut();
  document.getElementById('donutChart').innerHTML='';
  if(!items.length){
    document.getElementById('donutChart').innerHTML='<div class="empty-ring"></div>';
    document.getElementById('donutHint').textContent='暂无支出记录';
    return;
  }
  document.getElementById('donutHint').textContent='悬停查看明细';
  var chart=++chartRevision;
  ensureChart(function(ok){
    if(chart!==chartRevision||!state.entries.length)return;

    if(!ok||!document.getElementById('donutChart')){drawFallbackDonut(items,total);return}
    var dom=document.getElementById('donutChart');
    function color(value){return getComputedStyle(dom).getPropertyValue(value.slice(4,-1)).trim()}
    function palette(name){return getComputedStyle(dom).getPropertyValue(name).trim()}
    donutInstance=window.echarts.init(dom,'light',{renderer:'canvas'});
    donutInstance.setOption({
      animation:!reduceMotion,animationDuration:1100,animationEasing:'cubicOut',animationDelay:function(i){return i*90},
      tooltip:{trigger:'item',formatter:function(p){return p.name+'<br/><b>'+fmt(p.value)+'</b> · '+p.percent+'%'},
        backgroundColor:palette('--popover')||palette('--card'),borderWidth:0,textStyle:{color:palette('--ink'),fontSize:12},padding:[9,13],extraCssText:'border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.18)'},
      series:[{
        type:'pie',radius:['64%','86%'],center:['50%','50%'],avoidLabelOverlap:true,
        startAngle:90,minAngle:2,
        itemStyle:{borderColor:palette('--card'),borderWidth:3,borderRadius:7},
        label:{show:false},labelLine:{show:false},
        emphasis:{scale:true,scaleSize:9,itemStyle:{shadowBlur:18,shadowColor:'rgba(21,40,31,.18)'}},
        data:items.map(function(it){return {name:it.name,value:it.value,itemStyle:{color:color(it.color)}}})
      }]
    });
    donutInstance.on('mouseover',function(p){
      if(!p||!p.data)return;
      countUp(centerVal,0,function(){return fmt(p.value)});centerLbl.textContent=p.name+' · '+p.percent+'%';
    });
    donutInstance.on('mouseout',function(){countUp(centerVal,0,function(){return fmt(total)});centerLbl.textContent='总支出'});
    legend.querySelectorAll('.legend-row').forEach(function(row){
      var i=Number(row.dataset.i);
      row.addEventListener('mouseenter',function(){
        donutInstance.dispatchAction({type:'downplay',seriesIndex:0});
        donutInstance.dispatchAction({type:'highlight',seriesIndex:0,dataIndex:i});
        var it=items[i];countUp(centerVal,0,function(){return fmt(it.value)});centerLbl.textContent=it.name+' · '+Math.round(it.value/total*100)+'%';
      });
      row.addEventListener('mouseleave',function(){
        donutInstance.dispatchAction({type:'downplay',seriesIndex:0});
        countUp(centerVal,0,function(){return fmt(total)});centerLbl.textContent='总支出';
      });
    });

  });
}
function drawFallbackDonut(items,total){
  var box=document.getElementById('donutChart'),R=64,circ=2*Math.PI*R,off=0;
  var segs=items.map(function(it){
    var len=circ*(it.value/total),o=-off;off+=len;
    return '<circle data-dash="'+len+' '+(circ-len)+'" cx="105" cy="105" r="'+R+'" fill="none" stroke="'+it.color+'" stroke-width="22" stroke-dasharray="0 '+circ+'" stroke-dashoffset="'+o+'" transform="rotate(-90 105 105)"/>';
  }).join('');
  box.innerHTML='<svg class="donut-fallback" width="210" height="210" viewBox="0 0 210 210">'+segs+'</svg>';
  setTimeout(function(){box.querySelectorAll('circle').forEach(function(c){c.setAttribute('stroke-dasharray',c.dataset.dash)})},180);
}

/* ==================== bill ==================== */
function renderBill(){
  var p=projOf(currentProject),box=document.getElementById('billDetail');
  if(!p){box.innerHTML='<div class="empty">请新建项目</div>';return}
  var es=entriesOf(p.id),total=sum(es),pct=p.budget?Math.round(total/p.budget*100):0,over=p.budget>0&&total>p.budget;
  var m=byCat(es),col=over?'var(--red)':'var(--forest)';
  document.getElementById('billHint').textContent=p.name;
  var catBoxes=Object.keys(CATS).map(function(k){
    var c=CATS[k],v=m[k]||0;
    return '<div class="cat-box"><label><span class="tag-dot" style="background:'+c.color+'"></span>'+c.name+'</label>'+
      '<b class="num">'+fmt(v)+'</b><small>'+(total?Math.round(v/total*100):0)+'% 占比 · '+'已记录支出'+'</small></div>';
  }).join('');
  var rows=es.slice().sort(function(a,b){return b.date.localeCompare(a.date)}).map(function(e){
    var c=CATS[e.cat]||CATS.other;
    return '<tr><td class="num" style="color:var(--muted)">'+esc(e.date)+'</td>'+
      '<td><span class="tag" style="background:'+c.bg+';color:'+c.color+'"><span class="tag-dot" style="background:'+c.color+'"></span>'+c.name+'</span></td>'+
      '<td>'+esc(e.note)+'</td><td style="color:var(--faint)">'+esc(e.source||'')+'</td><td class="amt-cell num">'+fmt2(e.amount)+'</td></tr>';
  }).join('');
  box.innerHTML='<div class="bill-head"><div class="bill-title"><h2>'+esc(p.name)+'</h2>'+
      '<p>'+esc([p.code,p.client&&'客户 '+p.client,p.start&&'开始 '+p.start,p.status].filter(Boolean).join(' · '))+'</p></div>'+
      '<div class="bill-total"><label>项目已记录支出</label><b class="num" id="billTotal">¥0</b></div></div>'+
    '<div class="budget-row"><span>'+(p.budget?'预算 '+fmt(p.budget):'未设预算')+
    (p.id==='unassigned'?'':' <button type="button" id="btnBudget" class="link">设置预算</button>')+'</span>'+
    (p.budget?'<span class="num">'+(over?'超出 '+fmt(total-p.budget):'剩余 '+fmt(p.budget-total))+' · '+pct+'%</span>':'')+'</div>'+
    (p.budget?'<div class="bill-progress"><i data-w="'+Math.min(100,pct)+'" style="background:'+col+'"></i></div>':'')+
    projectUsage(p.id)+
    '<div class="cat-grid">'+catBoxes+'</div>'+
    '<div class="card-head" style="padding:13px 0;border-bottom:1px solid var(--line-soft)"><h2 style="font-size:13px">账单明细</h2><span class="hint">'+es.length+' 笔</span></div>'+
    (es.length?'<div class="table-scroll"><table><thead><tr><th>日期</th><th>类型</th><th>说明</th><th>来源</th><th style="text-align:right">金额</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<div class="empty">该项目暂无支出记录</div>');
  document.getElementById('btnBudget')?.addEventListener('click',function(){budgetModal(p)});
  countUp(document.getElementById('billTotal'),total,function(v){return fmt(v)},900);
  setTimeout(function(){var i=box.querySelector('.bill-progress i');if(i)i.style.width=i.dataset.w+'%'},140);
}

/* ==================== entries ==================== */
function renderEntryFilters(){
  var fc=document.getElementById('filterCat'),fp=document.getElementById('filterProj'),cv=fc.value,pv=fp.value;
  fc.innerHTML='<option value="">全部类型</option>'+Object.keys(CATS).map(function(k){return '<option value="'+k+'">'+CATS[k].name+'</option>'}).join('');
  fp.innerHTML='<option value="">全部项目</option>'+state.projects.map(function(p){return '<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>'}).join('');
  fc.value=cv;fp.value=projOf(pv)?pv:'';
}
function renderEntries(){
  var q=(document.getElementById('searchInput').value||'').toLowerCase();
  var fc=document.getElementById('filterCat').value,fp=document.getElementById('filterProj').value;
  var es=state.entries.filter(function(e){
    if(fc&&e.cat!==fc)return false;if(fp&&e.projectId!==fp)return false;
    if(q){var p=projOf(e.projectId),s=(e.note+' '+(p?p.name:'')+' '+(e.source||'')).toLowerCase();if(s.indexOf(q)<0)return false}
    return true;
  }).sort(function(a,b){return b.date.localeCompare(a.date)});
  document.getElementById('entryCountLabel').textContent='共 '+es.length+' 笔 · 合计 '+fmt(sum(es));
  var box=document.getElementById('entryTable');
  if(!es.length){box.innerHTML='<div class="empty">'+(state.entries.length?'没有符合条件的支出':'暂无已记录支出')+'</div>';return}
  box.innerHTML='<div class="table-scroll"><table><thead><tr><th>日期</th><th>项目</th><th>费用类型</th><th>说明</th><th>来源</th><th style="text-align:right">金额</th><th></th></tr></thead><tbody>'+
    es.map(function(e){
      var c=CATS[e.cat]||CATS.other;
      return '<tr><td class="num" style="color:var(--muted)">'+esc(e.date)+'</td><td>'+projectPicker(e)+'</td>'+
        '<td><span class="tag" style="background:'+c.bg+';color:'+c.color+'"><span class="tag-dot" style="background:'+c.color+'"></span>'+c.name+'</span></td>'+
        '<td>'+esc(e.note)+'</td><td style="color:var(--faint);font-size:11.5px">'+esc(e.source||'')+'</td>'+
        '<td class="amt-cell num">'+fmt2(e.amount)+'</td>'+
        '<td style="width:36px">'+(e.imported?'': '<button class="row-del" data-del="'+esc(e.id)+'" aria-label="删除这笔支出" title="删除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>')+'</td></tr>';
    }).join('')+'</tbody></table></div>';
  box.querySelectorAll('[data-del]').forEach(function(b){
    b.addEventListener('click',function(){
      if(saveLocal({...localState,entries:localState.entries.filter(function(e){return e.id!==b.dataset.del})})){renderAll();toast('已删除该笔支出')}
    });
  });
}
['searchInput','filterCat','filterProj'].forEach(function(id){document.getElementById(id).addEventListener('input',renderEntries)});

/* ==================== nav / observers ==================== */
document.getElementById('nav').addEventListener('click',function(e){
  var b=e.target.closest('.nav-item');if(!b)return;
  document.getElementById(b.dataset.target).scrollIntoView({behavior:reduceMotion?'instant':'smooth',block:'start'});
});
var navObs=new IntersectionObserver(function(es){es.forEach(function(en){
  if(en.isIntersecting){var id=en.target.id;document.querySelectorAll('.nav-item').forEach(function(n){n.classList.toggle('active',n.dataset.target===id)})}
})},{rootMargin:'-15% 0px -70% 0px',threshold:0});
document.querySelectorAll('section').forEach(function(s){navObs.observe(s)});
var revealObs=new IntersectionObserver(function(es){es.forEach(function(en){if(en.isIntersecting){en.target.classList.add('in');revealObs.unobserve(en.target)}})},{threshold:.08});
document.querySelectorAll('.reveal').forEach(function(el){revealObs.observe(el)});
window.addEventListener('scroll',function(){
  var h=document.documentElement,sc=h.scrollTop/Math.max(1,h.scrollHeight-h.clientHeight)*100;
  document.getElementById('scrollProgress').style.width=sc+'%';
},{passive:true});

/* ==================== modals ==================== */
var mask=document.getElementById('modalMask'),modalEl=document.getElementById('modal');
var dialogTrigger;
function openModal(html){
  dialogTrigger=document.activeElement;
  modalEl.innerHTML=html;mask.classList.add('show');
  modalEl.querySelector('input,select')?.focus();
}
function closeModal(){mask.classList.remove('show');dialogTrigger?.focus()}
mask.addEventListener('keydown',function(event){
  if(event.key==='Escape')closeModal();
  if(event.key!=='Tab')return;
  var focusable=Array.from(modalEl.querySelectorAll('button,input,select,textarea'));
  var target=event.shiftKey?focusable[0]:focusable.at(-1);
  if(document.activeElement===target){
    event.preventDefault();
    (event.shiftKey?focusable.at(-1):focusable[0])?.focus();
  }
});

mask.addEventListener('click',function(e){if(e.target===mask)closeModal()});
function mhead(t){return '<div class="modal-head"><h3 id="modalTitle">'+t+'</h3><button aria-label="关闭" class="modal-x" onclick="closeModal()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button></div>'}
function addEntryModal(){
  var available=state.projects.some(function(p){return p.id==='unassigned'})?state.projects:state.projects.concat(unassigned);
  var opts=available.map(function(p){return '<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>'}).join('');
  var cats=Object.keys(CATS).map(function(k){return '<option value="'+k+'">'+CATS[k].name+'</option>'}).join('');
  openModal(mhead('记一笔支出')+'<div class="modal-body">'+
    '<div class="field"><label for="fProj">所属项目</label><select id="fProj">'+opts+'</select></div>'+
    '<div class="field-row"><div class="field"><label for="fCat">费用类型</label><select id="fCat">'+cats+'</select></div><div class="field"><label for="fDate">日期</label><input type="date" id="fDate" value="'+today()+'"></div></div>'+
    '<div class="field"><label for="fAmt">金额（元）</label><input type="number" id="fAmt" placeholder="0.00" min="0" step="0.01"></div>'+
    '<div class="field"><label for="fSrc">来源</label><select id="fSrc"><option>手动</option><option>算力</option><option>发票</option></select></div>'+
    '<div class="field"><label for="fNote">说明</label><textarea id="fNote" rows="2" placeholder="例如：客户现场沟通、模型 API 调用…"></textarea></div></div>'+
    '<div class="modal-foot"><button class="btn" onclick="closeModal()">取消</button><button class="btn primary" id="fSave">保存</button></div>');
  document.getElementById('fSave').addEventListener('click',function(){
    var amt=Number(document.getElementById('fAmt').value);
    var date=document.getElementById('fDate').value;
    if(!Number.isFinite(amt)||amt<=0||amt>1e12||Math.round(amt*100)===0){toast('请输入有效金额');return}
    if(!date){toast('请选择日期');return}
    var pid=document.getElementById('fProj').value;
    var entry={id:uid(),projectId:pid,cat:document.getElementById('fCat').value,
      date:date,amount:Math.round(amt*100)/100,source:document.getElementById('fSrc').value,
      note:document.getElementById('fNote').value||'未填写说明'};
    if(saveLocal({...localState,entries:localState.entries.concat(entry)})){
      currentProject=pid;closeModal();renderAll();toast('支出已记录');
    }
  });
}
function addProjectModal(){
  openModal(mhead('新建项目')+'<div class="modal-body">'+
    '<div class="field"><label for="pName">项目名称</label><input id="pName" placeholder="例如：某某公司官网改版"></div>'+
    '<div class="field-row"><div class="field"><label for="pCode">项目编号</label><input id="pCode" placeholder="自动生成"></div><div class="field"><label for="pClient">客户</label><input id="pClient" placeholder="客户名称"></div></div>'+
    '<div class="field-row"><div class="field"><label for="pBudget">预算（元）</label><input type="number" id="pBudget" placeholder="0" min="0"></div><div class="field"><label for="pStatus">状态</label><select id="pStatus"><option>进行中</option><option>已结项</option><option>筹备中</option></select></div></div>'+
    '<div class="field"><label for="pStart">开始日期</label><input type="date" id="pStart" value="'+today()+'"></div></div>'+
    '<div class="modal-foot"><button class="btn" onclick="closeModal()">取消</button><button class="btn primary" id="pSave">创建</button></div>');
  document.getElementById('pSave').addEventListener('click',function(){
    var name=document.getElementById('pName').value.trim();if(!name){toast('请输入项目名称');return}
    var id=uid();
    var budget=Number(document.getElementById('pBudget').value);
    if(!validBudget(budget)){toast('请输入有效预算');return}
    var project={id:id,name:name,code:document.getElementById('pCode').value||('PRJ-'+(localState.projects.length+1)),
      client:document.getElementById('pClient').value,budget:Math.round(budget*100)/100,
      status:document.getElementById('pStatus').value,start:document.getElementById('pStart').value};
    if(saveLocal({...localState,projects:localState.projects.concat(project)})){
      currentProject=id;closeModal();renderAll();toast('项目已创建');
    }
  });
}
function exportData(){
  var rows=[['项目','项目编号','日期','费用类型','说明','来源','金额(元)']];
  state.entries.forEach(function(e){var p=projOf(e.projectId),c=CATS[e.cat]||CATS.other;
    rows.push([p?p.name:'',p?p.code:'',e.date,c.name,e.note,e.source||'',e.amount])});
  var csv='\ufeff'+rows.map(function(r){return r.map(function(x){return csvCell(x)}).join(',')}).join('\r\n');
  var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  a.download='创擎成本流水_'+today()+'.csv';a.click();setTimeout(function(){URL.revokeObjectURL(a.href)},1000);toast('已导出 CSV');
}
document.getElementById('btnAddEntry').addEventListener('click',addEntryModal);
document.getElementById('btnAddProject').addEventListener('click',addProjectModal);
document.getElementById('btnExport').addEventListener('click',exportData);

/* ==================== boot ==================== */
function renderAll(){
  if(!projOf(currentProject)&&state.projects.length)currentProject=state.projects[0].id;
  renderKpis();renderUsage();renderProjList();renderDonut();renderBill();renderEntryFilters();renderEntries();
  document.getElementById('navProjCount').textContent=state.projects.length;
  document.getElementById('navEntryCount').textContent=state.entries.length;
  document.getElementById('btnRefresh').disabled=Boolean(snapshot.refreshing);
}
startWorkspace();
