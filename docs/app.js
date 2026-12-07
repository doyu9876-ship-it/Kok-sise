{
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const won=n=>n==null||isNaN(n)?'-':Math.round(n).toLocaleString('ko-KR')+'원';
const safeUrl=u=>/^https:\/\//.test(u||'')?u:'';
const css=n=>getComputedStyle(document.body).getPropertyValue(n).trim();

const PH='<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M18 6h24l-6 32H24z" fill="#cfe3d9"/><circle cx="30" cy="46" r="9" fill="#f2711c"/></svg>';
window.KOK_PH=PH;
const th=p=>`<div class="th">${safeUrl(p.image)?`<img src="${esc(safeUrl(p.image))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.outerHTML=window.KOK_PH">`:PH}</div>`;

const CATS=[['전체',null],['동호인 클럽','동호인'],['선수·대회','선수'],['나일론·야외','야외']];
const PER={30:'1개월',90:'3개월',180:'6개월',365:'1년'};
let P=[],cat=null,days=90,cur=null,alarms={},mine=null,updated='';
try{mine=localStorage.getItem('kokMine')}catch(e){}
try{alarms=JSON.parse(localStorage.getItem('kokAlarms')||'{}')}catch(e){}
try{const s=JSON.parse(localStorage.getItem('kokPrefs')||'{}');if(PER[s.days])days=s.days}catch(e){}

// ---- 기간 통계: 평균, 최저·최고, 하위 20%(저점선), 하위 40%, 상위 20% ----
const q=(a,p)=>{const s=[...a].sort((x,y)=>x-y),k=(s.length-1)*p,f=Math.floor(k);return s[f]+(s[Math.min(f+1,s.length-1)]-s[f])*(k-f)};
const ymd=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function st(p){
  const c=new Date();c.setDate(c.getDate()-days);
  const h=(p.history||[]).filter(r=>r[0]>=ymd(c)),v=h.map(r=>r[1]);
  if(!v.length)return{h,n:0,rank:6,pc:0};
  const avg=v.reduce((a,b)=>a+b,0)/v.length,x=p.price;
  const o={h,n:v.length,avg,min:Math.min(...v),max:Math.max(...v),p20:q(v,.2),p40:q(v,.4),p80:q(v,.8),diff:x-avg,pc:(x-avg)/avg*100};
  const need=p.minN||14;
  if(o.n<need)Object.assign(o,{rank:5,cls:'wait',lab:p.src=='web'?`기록 ${o.n}회째`:`수집 ${o.n}일째`});
  else if(x<=o.min)Object.assign(o,{rank:0,cls:'lo',lab:'최저가'});
  else if(x<=o.p20)Object.assign(o,{rank:1,cls:'lo',lab:'저점'});
  else if(x<=o.p40)Object.assign(o,{rank:2,cls:'lo',lab:'저점 근처'});
  else if(x>=o.p80)Object.assign(o,{rank:4,cls:'hi',lab:'고점'});
  else o.rank=3;
  return o;
}
const chg=(s,long)=>{
  if(!s.n||s.n<2||Math.abs(s.pc)<.05)return`<span class="fl">${long?PER[days]+' 평균과 같아요':'0.0%'}</span>`;
  const d=s.diff<0,c=d?'dn':'up',t=`${d?'−':'+'}${Math.abs(s.pc).toFixed(1)}%`;
  return long?`<span class="${c}">${PER[days]} 평균보다 ${won(Math.abs(s.diff))} ${d?'싸요':'비싸요'} (${t})</span>`:`<span class="${c}">${t}</span>`;
};

// ---- 불러오기 ----
async function load(){
  let d=window.KOK_DATA;
  if(!d){try{const r=await fetch('data/latest.json',{cache:'no-store'});d=await r.json()}catch(e){$('headline').textContent='시세를 불러오지 못했어요';return}}
  P=d.products||[];
  const u=(d.updated||'').match(/(\d+)-(\d+)-(\d+) (\d+:\d+)/);
  updated=(u?`${+u[2]}월 ${+u[3]}일 ${u[4]} 기준`:'')+(d.mock?' · 예시 데이터':'');
  render();calcInit();renderMy();
}

// ---- 목록 ----
$('cats').innerHTML=CATS.map((c,i)=>`<button data-i="${i}" aria-pressed="${i==0}">${c[0]}</button>`).join('');
$('cats').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;cat=CATS[+b.dataset.i][1];$('cats').querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x==b));render()});
function setDays(d){days=d;try{localStorage.setItem('kokPrefs',JSON.stringify({days}))}catch(e){}
  for(const g of [$('period'),$('ptabs')])g.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.d==days));
  render();if(cur)fill(cur)}
for(const g of [$('period'),$('ptabs')])g.addEventListener('click',e=>{const b=e.target.closest('button');if(b)setDays(+b.dataset.d)});
$('q').oninput=render;$('sort').onchange=render;

const row=(p,s,extra)=>`<button class="row" data-id="${esc(p.id)}">${th(p)}
  <div class="mid"><div class="nm"><span>${esc(p.brand)} ${esc(p.model)}</span>${s.lab?`<em class="tag ${s.cls}" style="font-style:normal">${s.lab}</em>`:''}</div>
  <div class="ds num">${extra||`개당 ${won(p.unit)}${p.src=='web'&&p.coupang?` · 쿠팡 ${won(p.coupang.price)}`:` · ${p.qty}개입`}`}</div></div>
  <div class="rt"><div class="pr num">${won(p.price)}</div><div class="ch num">${chg(s)}</div></div></button>`;
function render(){
  const t=$('q').value.trim().toLowerCase().replace(/\s/g,''),k=$('sort').value;
  const all=P.map(p=>[p,st(p)]);
  const L=all.filter(([p])=>(!cat||p.use==cat)&&(!t||(p.brand+p.model+p.mat).toLowerCase().replace(/\s/g,'').includes(t)));
  L.sort((a,b)=>k=='unit'?a[0].unit-b[0].unit:k=='price'?a[0].price-b[0].price:k=='grade'?a[0].grade.localeCompare(b[0].grade):(a[1].rank-b[1].rank)||(a[1].pc-b[1].pc));
  $('list').innerHTML=L.length?L.map(([p,s])=>row(p,s)).join(''):`<p class="empty">${P.length?'찾는 셔틀콕이 없어요':'아직 수집된 시세가 없어요'}</p>`;
  $('hint').textContent=k=='sig'?`${PER[days]} 평균가보다 싼 순서예요`:'';
  hero(all);
}
const onRow=e=>{const r=e.target.closest('.row');if(r)open(P.find(p=>p.id==r.dataset.id))};

// ---- 맨 위 카드: 내 콕이 있으면 내 콕, 없으면 지금 저점 TOP 3 ----
const VERD={0:['지금 사세요',''],1:['지금 사세요',''],2:['사도 괜찮아요',''],3:['평소 가격이에요',''],4:['기다리세요','hi']};
function spark(s){
  const h=s.h;if(h.length<2)return'';const v=h.map(r=>r[1]),mn=Math.min(...v),mx=Math.max(...v),sp=(mx-mn)||1;
  const pts=v.map((n,i)=>`${(i/(v.length-1)*116+2).toFixed(1)},${(4+(mx-n)/sp*36).toFixed(1)}`).join(' ');
  return`<svg class="spark" viewBox="0 0 120 44" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" opacity=".9"/><circle cx="${pts.split(' ').pop().split(',')[0]}" cy="${pts.split(' ').pop().split(',')[1]}" r="3.5" fill="#ffc58f"/></svg>`;
}
// 콕시세 지수: 각 콕의 (그날 가격 ÷ 그 콕의 전체 평균)을 평균 내 ×100. 100보다 낮으면 전반적으로 싼 시기
function index(){
  const c=new Date();c.setDate(c.getDate()-days);const cut=ymd(c),by={};
  for(const p of P){const h=p.history||[];if(!h.length)continue;const a=h.reduce((x,r)=>x+r[1],0)/h.length;
    for(const [d,v] of h)if(d>=cut)(by[d]=by[d]||[]).push(v/a)}
  return Object.keys(by).sort().map(d=>[d,by[d].reduce((x,y)=>x+y,0)/by[d].length*100]);
}
function ixChart(ser){
  if(ser.length<2)return'';const v=ser.map(r=>r[1]),mn=Math.min(...v,100),mx=Math.max(...v,100),sp=(mx-mn)||1,W=300,H=42;
  const x=i=>i/(v.length-1)*W,y=n=>4+(mx-n)/sp*(H-8);
  const pts=v.map((n,i)=>`${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(' ');
  return`<svg class="ixc" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${y(100)}" y2="${y(100)}" stroke="#fff" stroke-opacity=".3" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/><polyline points="${pts}" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
function hero(all){
  const H=$('hero'),m=P.find(p=>p.id==mine);
  const top=[...all].sort((a,b)=>(a[1].rank-b[1].rank)||(a[1].pc-b[1].pc));
  const lows=top.filter(x=>x[1].rank<=1),wait=all.length&&all.every(x=>x[1].rank>=5);
  const mini=([p,s])=>{const d=s.n>=2&&Math.abs(s.pc)>=.05;return`<button class="hrow" data-id="${esc(p.id)}">${th(p)}<span class="n">${esc(p.brand)} ${esc(p.model)}</span><span class="r num">${won(p.price)}<small class="${d&&s.diff>0?'up':''}">${d?`${s.diff<0?'−':'+'}${Math.abs(s.pc).toFixed(1)}%`:'평균 수준'}</small></span></button>`};
  if(m){
    const s=st(m),o=(m.offers||[]).find(x=>safeUrl(x.link)),v=s.rank==5?[`시세 모으는 중 · ${m.src=='web'?s.n+'회 기록':s.n+'일째'}`,'wait']:VERD[s.rank];
    const d=s.n>=2&&Math.abs(s.pc)>=.05;
    const oth=top.filter(([p,x])=>p.id!=m.id&&x.rank<=2).slice(0,2);
    H.innerHTML=`<div class="htop"><span class="when">우리 클럽 콕 · ${esc(updated)}</span><button class="hlink" data-act="pick">변경</button></div>
      <div class="mine1" data-id="${esc(m.id)}">${th(m)}<div><div class="n">${esc(m.brand)} ${esc(m.model)}</div><div class="s">${m.src=='web'?'네이버 최저가':'쿠팡 판매가'} · 개당 ${won(m.unit)}${m.src=='web'&&m.coupang?` · 쿠팡 ${won(m.coupang.price)}`:''}</div></div></div>
      <div class="mp"><div><div class="p num">${won(m.price)}</div><div class="c num ${d?(s.diff<0?'':'up'):'fl'}">${d?`${PER[days]} 평균보다 ${won(Math.abs(s.diff))} ${s.diff<0?'싸요':'비싸요'}`:`${PER[days]} 평균 수준이에요`}</div></div>${spark(s)}</div>
      <span class="verdict ${v[1]}">${v[0]}</span>
      ${o?`<a class="hcta cork" href="${esc(safeUrl(o.link))}" target="_blank" rel="sponsored noopener">쿠팡에서 ${won(o.price)}에 사기</a>`:''}
      ${oth.length?`<div class="others">다른 저점 콕 ${oth.map(([p])=>`<button data-id="${esc(p.id)}">${esc(p.brand)} ${esc(p.model)}</button>`).join(', ')}</div>`:''}`;
  }else{
    const t3=(lows.length?lows:top).slice(0,3),ser=index(),last=ser.length?ser[ser.length-1][1]:null;
    const base=ser.length>7?ser[ser.length-8][1]:ser.length?ser[0][1]:null,dd=last&&base?last-base:0,lbl=ser.length>7?'1주 전보다':'처음보다';
    H.innerHTML=`<div class="htop"><span class="when">${esc(updated)}</span><button class="hlink" data-act="pick">+ 우리 클럽 콕 등록</button></div>
      <div class="ix"><div><div class="lab">콕시세 지수 <i>평균=100</i></div><div class="v num">${last?last.toFixed(1):'-'}</div></div>
      <div class="d num ${Math.abs(dd)<.05?'fl':dd<0?'':'up'}">${last?(Math.abs(dd)<.05?`${lbl} 그대로`:`${lbl} ${dd<0?'▼':'▲'}${Math.abs(dd).toFixed(1)}`):''}<br><span style="font-weight:500;opacity:.8">${last?(last<99?'전반적으로 싼 시기':last>101?'전반적으로 비싼 시기':'평소 수준'):'시세를 모으는 중'}</span></div></div>
      ${ixChart(ser)}
      <div class="hsub"><span>${wait?'평균보다 싼 콕':'지금 저점 TOP 3'}</span><span style="font-weight:500;opacity:.75">${lows.length?`저점 ${lows.length}개 중`:''}</span></div>
      <div class="tiles">${t3.map(([p,s])=>{const d=s.n>=2&&Math.abs(s.pc)>=.05;return`<button class="tile" data-id="${esc(p.id)}"><span class="n">${esc(p.brand)} ${esc(p.model)}</span><b class="num">${won(p.price)}</b><small class="num ${d&&s.diff>0?'up':''}">${d?`${s.diff<0?'−':'+'}${Math.abs(s.pc).toFixed(1)}%`:'평균 수준'}</small></button>`}).join('')}</div>`;
  }
}
$('hero').addEventListener('click',e=>{
  if(e.target.closest('a'))return;
  if(e.target.closest('[data-act=pick]'))return openPick();
  const t=e.target.closest('[data-id]');if(t)open(P.find(p=>p.id==t.dataset.id));
});

// ---- 내 콕 고르기 ----
const pick=$('pick');
function openPick(){
  $('pkList').innerHTML=[...P].sort((a,b)=>(a.brand+a.model).localeCompare(b.brand+b.model,'ko')).map(p=>row(p,st(p),`${esc(p.mat)} · 개당 ${won(p.unit)}${p.id==mine?' · <b style="color:var(--court)">내 콕</b>':''}`)).join('');
  pick.classList.add('on');document.body.style.overflow='hidden';
}
const closePick=()=>{pick.classList.remove('on');if(!dlg.classList.contains('on'))document.body.style.overflow=''};
$('pkClose').onclick=closePick;pick.addEventListener('click',e=>{if(e.target==pick)return closePick();const r=e.target.closest('.row');if(r){setMine(r.dataset.id);closePick()}});
function setMine(id){mine=id;try{id?localStorage.setItem('kokMine',id):localStorage.removeItem('kokMine')}catch(e){}render();window.scrollTo(0,0)}
$('list').addEventListener('click',onRow);$('myList').addEventListener('click',onRow);

// ---- 상세 ----
const dlg=$('dlg'),close=()=>{dlg.classList.remove('on');cur=null;document.body.style.overflow=''};
$('dClose').onclick=close;dlg.addEventListener('click',e=>{if(e.target==dlg)close()});
document.addEventListener('keydown',e=>{if(e.key=='Escape'){closePick();close()}});
function open(p){if(!p)return;cur=p;fill(p);dlg.classList.add('on');document.body.style.overflow='hidden';$('sheet').scrollTop=0;requestAnimationFrame(draw)}
function head(price,label){$('dPrice').textContent=won(price);$('dChg').innerHTML=label}
const dnw=p=>'https://search.shopping.naver.com/search/all?query='+encodeURIComponent(p.query||(p.brand+' '+p.model));
function fill(p){
  const s=st(p);
  $('dPic').innerHTML=th(p);
  $('dPin').setAttribute('aria-pressed',p.id==mine);$('dPin').textContent=p.id==mine?'내 콕 ✓':'내 콕으로';$('dTitle').textContent=`${p.brand} ${p.model}`;$('dSub').textContent=`${p.mat} · ${p.spd} · ${p.qty}개입`;
  $('dSrc').textContent=p.src=='web'?`네이버 최저가 기준 · ${p.checked} 확인`:`쿠팡 판매가 · ${p.checked} 확인`;
  head(p.price,chg(s,true));
  // 가격 범위 막대
  $('rTitle').textContent=`${PER[days]} 가격 범위`;
  if(s.n>=2&&s.max>s.min){
    const at=v=>Math.min(100,Math.max(0,(v-s.min)/(s.max-s.min)*100));
    $('range').innerHTML=`${s.n>=14?`<div class="lowz" style="width:${at(s.p20)}%"></div>`:''}<div class="mk" style="left:${at(p.price)}%"></div><div class="lb num" style="left:${at(p.price)}%;transform:translateX(${at(p.price)<15?'-8px':at(p.price)>85?'calc(-100% + 8px)':'-50%'})">지금 ${won(p.price)}</div>`;
    $('rl').innerHTML=`<div>최저<b class="num">${won(s.min)}</b></div><div style="text-align:right">최고<b class="num">${won(s.max)}</b></div>`;
  }else{$('range').innerHTML='';$('rl').innerHTML='<div>가격 기록이 쌓이면 범위를 보여드려요</div>'}
  // 구매 제안
  const tip=s.rank==5?`<b>시세를 모으는 중이에요 (${p.src=='web'?`${s.n}회 기록`:`${s.n}일째`})</b><br>${p.src=='web'?'기록이 4회 쌓이면':'2주가 지나면'} 지금 가격이 싼지 비싼지 알려드려요.`
   :s.rank<=1?`<b>지금이 살 때예요</b><br>${PER[days]} 중 가장 싼 구간이에요. 클럽 재고가 있다면 넉넉히 사두세요.`
   :s.rank==2?`<b>싼 편이에요</b><br>급하면 지금 사도 괜찮아요. 저점은 ${won(s.p20)} 이하예요.`
   :s.rank==4?`<b>지금은 비싼 편이에요</b><br>급하지 않다면 ${won(s.p40)} 아래로 내려올 때까지 기다려 보세요.`
   :`<b>평소 가격이에요</b><br>필요한 만큼만 사고, 목표가 알림을 걸어두세요.`;
  $('dTip').innerHTML=`<svg width="22" height="22" viewBox="0 0 24 24" style="flex:none;color:var(--court)" fill="currentColor"><circle cx="12" cy="12" r="10" opacity=".15"/><path d="M12 7v6M12 16.5v.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg><div>${tip}</div>`;
  $('dDesc').textContent=p.desc||'';
  const cp=p.coupang,gap=cp&&p.src=='web'?cp.price-p.price:null;
  $('dInfo').innerHTML=[['개당 가격',won(p.unit)],cp&&p.src=='web'?['쿠팡 판매가',`${won(cp.price)}${gap?` (${gap>0?'+':'−'}${won(Math.abs(gap))})`:' (최저가와 같음)'}`]:null,[PER[days]+' 평균',won(s.avg)],s.rank<5?['저점 기준',won(s.p20)+' 이하']:null,p.box?['25타 박스',`${won(p.box.price)} · 개당 ${won(p.box.unit)}`]:null,['등급',p.grade],['가격 기준',p.src=='web'?'네이버 최저가 (직접 확인)':'쿠팡 판매가']].filter(Boolean).map(r=>`<li><span>${r[0]}</span><b class="num">${esc(r[1])}</b></li>`).join('');
  const of=(p.offers||[]).filter(o=>safeUrl(o.link));
  $('dOffBlk').hidden=!of.length;
  $('dOffers').innerHTML=of.map(o=>`<a class="offer" href="${esc(safeUrl(o.link))}" target="_blank" rel="sponsored noopener"><span>${esc(o.title||o.mall)}</span><b class="num">${won(o.price)}</b><i>›</i></a>`).join('');
  const g2=of.length&&p.src=='web'?of[0].price-p.price:0;
  $('cta').innerHTML=(of.length?`<a href="${esc(safeUrl(of[0].link))}" target="_blank" rel="sponsored noopener">쿠팡에서 ${won(of[0].price)}에 사기</a>`:'')+`<div class="ctasub">${of.length&&p.src=='web'?(g2>0?`네이버 최저가보다 ${won(g2)} 비싸요 · `:'네이버 최저가 수준이에요 · '):''}<a href="${esc(dnw(p))}" target="_blank" rel="noopener">네이버에서 최저가 보기 ›</a></div>`;
  $('target').value=alarms[p.id]||Math.round((s.n>=14?s.p20:p.price*.93)/100)*100;
  showMine();
  for(const b of $('ptabs').querySelectorAll('button'))b.setAttribute('aria-pressed',+b.dataset.d==days);
  requestAnimationFrame(draw);
}
function showMine(){const a=alarms[cur.id];$('mine').textContent=a?(cur.price<=a?`목표가 ${won(a)}에 도달했어요!`:`목표가 ${won(a)} 저장됨 · 목표가 탭에서 모아볼 수 있어요`):'원하는 가격을 저장해두면 목표가 탭에서 도달 여부를 보여드려요.'}
$('dPin').onclick=()=>{if(!cur)return;setMine(cur.id==mine?null:cur.id);fill(cur)};
$('setA').onclick=()=>{const v=+$('target').value;if(!v||!cur)return;alarms[cur.id]=v;try{localStorage.setItem('kokAlarms',JSON.stringify(alarms))}catch(e){}showMine();renderMy()};

// ---- 차트: 선 + 옅은 면, 손가락으로 훑으면 그날 가격 ----
const svg=$('chart');let geo=null;
function draw(){
  if(!cur||!dlg.classList.contains('on'))return;const W=svg.clientWidth,H=svg.clientHeight;if(!W)return;
  const s=st(cur),h=s.h;
  if(h.length<2){svg.innerHTML=`<text x="${W/2}" y="${H/2}" text-anchor="middle" font-size="14" fill="${css('--mute')}">가격 기록이 쌓이면 그래프를 보여드려요</text>`;geo=null;return}
  const v=h.map(r=>r[1]),pad={l:12,r:12,t:20,b:20},mn=Math.min(...v),mx=Math.max(...v),sp=(mx-mn)||mx*.02;
  const x=i=>pad.l+i*(W-pad.l-pad.r)/(h.length-1),y=n=>pad.t+(mx+sp*.1-n)/(sp*1.2)*(H-pad.t-pad.b);
  const col=cur.price<=s.avg?css('--down'):css('--red');
  const pts=h.map((r,i)=>`${x(i).toFixed(1)},${y(r[1]).toFixed(1)}`);
  const iMin=v.indexOf(mn),iMax=v.indexOf(mx),mute=css('--mute');
  const lab=(i,t,dy)=>`<text x="${Math.min(W-pad.r,Math.max(pad.l,x(i)))}" y="${y(v[i])+dy}" text-anchor="${x(i)<W*.2?'start':x(i)>W*.8?'end':'middle'}" font-size="12" font-weight="600" fill="${mute}">${t}</text>`;
  svg.innerHTML=`<defs><linearGradient id="ga" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".18"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
   <line x1="${pad.l}" x2="${W-pad.r}" y1="${y(s.avg)}" y2="${y(s.avg)}" stroke="${css('--line')}" stroke-width="1.5" stroke-dasharray="4 4"/>
   <path d="M${pts[0]} L${pts.join(' L')} L${x(h.length-1)},${H-pad.b} L${pad.l},${H-pad.b}Z" fill="url(#ga)"/>
   <polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
   ${lab(iMax,'최고 '+won(mx),-8)}${iMin!=iMax?lab(iMin,'최저 '+won(mn),18):''}
   <circle cx="${x(h.length-1)}" cy="${y(v[v.length-1])}" r="4.5" fill="${col}" stroke="${css('--bg')}" stroke-width="2"/>
   <g id="scrub" style="display:none"><line id="sl" y1="${pad.t-8}" y2="${H-pad.b}" stroke="${mute}" stroke-width="1"/><circle id="sc" r="5" fill="${col}" stroke="${css('--bg')}" stroke-width="2"/></g>`;
  geo={x,y,h,pad,W,s};
}
function scrub(e){
  if(!geo)return;const r=svg.getBoundingClientRect(),px=(e.touches?e.touches[0].clientX:e.clientX)-r.left;
  const i=Math.round((px-geo.pad.l)/(geo.W-geo.pad.l-geo.pad.r)*(geo.h.length-1));if(i<0||i>=geo.h.length)return;
  const [d,val]=geo.h[i],[,m,dd]=d.split('-'),g=$('scrub');g.style.display='';
  $('sl').setAttribute('x1',geo.x(i));$('sl').setAttribute('x2',geo.x(i));$('sc').setAttribute('cx',geo.x(i));$('sc').setAttribute('cy',geo.y(val));
  head(val,`<span class="fl">${+m}월 ${+dd}일 가격</span>`);
}
function unscrub(){if(!cur)return;const g=$('scrub');if(g)g.style.display='none';head(cur.price,chg(st(cur),true))}
svg.addEventListener('pointermove',scrub);svg.addEventListener('pointerdown',scrub);svg.addEventListener('pointerleave',unscrub);svg.addEventListener('pointerup',e=>{if(e.pointerType!='mouse')unscrub()});
const ro=new ResizeObserver(draw);ro.observe(svg);

// ---- 박스계산 ----
function calcInit(){
  const boxed=P.filter(p=>p.box),cm=$('cModel');
  $('cNote').textContent=boxed.length?'박스 가격도 쿠팡 판매가 기준이에요.':'아직 박스 가격이 수집되지 않았어요. 모이면 자동으로 채워져요.';
  cm.innerHTML=boxed.map(p=>`<option value="${esc(p.id)}">${esc(p.brand)} ${esc(p.model)}</option>`).join('');
  cm.onchange=calc;$('cUse').oninput=calc;calc();
}
function calc(){
  const p=P.find(x=>x.id==$('cModel').value);if(!p){$('cSave').textContent='-';$('cList').innerHTML='';return}
  const n=Math.max(1,+$('cUse').value||0),yr=n*12,per=p.box.qty/12,one=p.price*yr,box=p.box.price/per*yr,save=one-box;
  $('cSave').textContent=save>0?won(save):'차이가 없어요';
  $('cList').innerHTML=[['1타씩 살 때 (1년 '+yr+'타)',won(one)],['25타 박스로 살 때',won(box)],['1년에 필요한 박스',Math.ceil(yr/per)+'박스'],['박스 개당 가격',won(p.box.unit)]].map(r=>`<li><span>${r[0]}</span><b class="num">${r[1]}</b></li>`).join('');
}

// ---- 도감 ----
const T=[['거위털','가장 좋은 비행감, 가장 비싸요',[95,75,100],'KBB 79, 삼화 더블랙, 강산연 블랙, 요넥스 AS 시리즈'],['오리털','거위털보다 무겁고 약하지만 부담이 적어요',[75,55,60],'요넥스 에어로클리어 K1'],['합성 깃털','깃털 대란의 대안, 잘 안 부러져요',[70,85,55],'빅터 NCS MAX, 요넥스 CROSSWIND 70(국내 미출시)'],['나일론','튼튼하고 싸지만 비행감은 달라요',[45,100,20],'요넥스 마비스 350·2000']];
$('types').innerHTML=T.map(t=>`<div class="type"><h3>${t[0]}</h3><p>${t[1]}</p><div class="mt">${['비행감','내구성','가격'].map((k,i)=>`<span>${k}</span><div class="meter"><i style="width:${t[2][i]}%"></i></div>`).join('')}</div><div class="ex">${t[3]}</div></div>`).join('');

// ---- 목표가 ----
function renderMy(){
  const L=P.filter(p=>alarms[p.id]);
  $('myList').innerHTML=L.length?L.map(p=>row(p,st(p),`목표 ${won(alarms[p.id])} · ${p.price<=alarms[p.id]?'<b style="color:var(--down)">도달!</b>':'대기 중'}`)).join(''):'<p class="empty">저장한 목표가가 없어요.<br>시세에서 셔틀콕을 눌러 목표가를 저장해 보세요.</p>';
}

// ---- 탭 (#home #calc #guide #my) ----
function route(){
  const k=location.hash.slice(1),v=['home','calc','guide','my'].includes(k)?k:'home';
  for(const n of ['home','calc','guide','my'])$('v-'+n).hidden=n!=v;
  document.querySelectorAll('.tabbar a').forEach(a=>a.dataset.v==v?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  window.scrollTo(0,0);
}
window.addEventListener('hashchange',route);route();
for(const g of [$('period'),$('ptabs')])g.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.d==days));

$('share').onclick=async()=>{
  const url=location.href.split('#')[0];
  try{if(navigator.share){await navigator.share({title:'콕시세 셔틀콕 가격 알리미',url});return}await navigator.clipboard.writeText(url);$('when').textContent='링크를 복사했어요'}catch(e){}
};
load();
}
