{
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const won=n=>n==null?'-':Math.round(n).toLocaleString('ko-KR')+'원';
const safeUrl=u=>/^https:\/\//.test(u||'')?u:'';
// 상품 사진: 없거나 못 불러오면 셔틀콕 그림으로 대신한다
const PH=`<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M18 8h24l-6 30H24z" fill="currentColor" opacity=".25"/><circle cx="30" cy="45" r="8" fill="#e8792b" opacity=".7"/></svg>`;
const pic=(p,cls)=>`<div class="${cls}">${safeUrl(p.image)?`<img src="${esc(safeUrl(p.image))}" alt="${esc(p.brand+' '+p.model)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createRange().createContextualFragment(window.KOK_PH))">`:PH}</div>`;
window.KOK_PH=PH;

// 셔틀콕 일러스트 깃털
let f='';for(let i=-7;i<=7;i+=2)f+=`<use href="#fth" transform="rotate(${i*3.2}) scale(1 ${1-Math.abs(i)*.012})"/>`;$('fan').innerHTML=f;

// 셔틀콕 도감(고정 콘텐츠)
const T=[['거위털','최상급 비행감, 가장 비쌈',[95,75,100],'시합·대회','요넥스 AS 시리즈, KBB 79·5000'],['오리털','거위털보다 무겁고 덜 튼튼, 가격 부담 적음',[75,55,60],'클럽 정기전·연습','요넥스 ACL-K1, KBB 3000, 강산연 골드'],['합성(인조 깃털)','깃털 대란의 대안, 잘 안 부러짐',[70,85,55],'연습·유소년·일부 대회','빅터 NCS MAX 카본소닉'],['나일론','튼튼하고 저렴, 비행감은 다름',[45,100,20],'야외·레저·입문','요넥스 마비스 350·2000']];
$('types').innerHTML=T.map(t=>`<div class="type"><h3>${t[0]}</h3><p>${t[1]}</p>${['비행감','내구성','가격'].map((k,i)=>`<div style="font-size:13px;margin-top:8px">${k}</div><div class="meter"><i style="width:${t[2][i]}%"></i></div>`).join('')}<dl><dt>추천 용도</dt><dd style="margin:0">${t[3]}</dd><dt>대표 모델</dt><dd style="margin:0">${t[4]}</dd></dl></div>`).join('');

const SIG={low:['low','저점 근처 · 매수 추천',0],mid:['mid','평시가 수준',1],high:['high','고점 근처 · 숨 고르기',2],collecting:['wait','시세 수집 중',3]};
let P=[],use='전체',cur=null,alarms={};
try{alarms=JSON.parse(localStorage.getItem('kokAlarms')||'{}')}catch(e){}

async function load(){
  let d=window.KOK_DATA;
  if(!d){try{const r=await fetch('data/latest.json',{cache:'no-store'});d=await r.json()}catch(e){$('meta').textContent='시세 데이터를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';return}}
  P=d.products||[];
  $('meta').textContent=`${d.updated} 업데이트 · ${esc(d.source||'쿠팡')} 판매가 기준 · 저점선=최근 1년 하위 20%, 고점선=상위 20%`+(d.mock?' · 지금 보이는 값은 테스트용 모의 데이터입니다':'');
  tick();render();calcInit();
}

function tick(){
  const lows=P.filter(p=>p.signal=='low').length,club=P.filter(p=>p.use=='동호인');
  const cu=club.length?club.reduce((a,p)=>a+p.unit,0)/club.length:null;
  const bx=P.filter(p=>p.box).sort((a,b)=>a.box.unit-b.box.unit)[0];
  $('tick').innerHTML=[['저점 종목',lows+'개','지금 살 만한 콕'],['동호인콕 평균',won(cu),'개당 가격'],[bx?bx.brand+' '+bx.model+' 박스':'박스 최저',bx?won(bx.box.unit):'-','개당 · 25타 기준']].map(t=>`<div><small>${esc(t[0])}</small><strong class="num">${t[1]}</strong><br><em>${t[2]}</em></div>`).join('');
}

const ub=$('uses');
ub.innerHTML=['전체','시합','동호인','연습','야외'].map(u=>`<button class="chip" aria-pressed="${u==use}" data-u="${u}">${u}</button>`).join('');
ub.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;use=b.dataset.u;ub.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x==b));render()});
$('q').oninput=render;$('sort').onchange=render;

const vsAvg=p=>p.avg?p.price/p.avg-1:0;
function render(){
  const t=$('q').value.trim().toLowerCase(),k=$('sort').value;
  const L=P.filter(p=>(use=='전체'||p.use==use)&&(!t||(p.brand+' '+p.model).toLowerCase().includes(t)));
  L.sort((a,b)=>k=='unit'?a.unit-b.unit:k=='price'?a.price-b.price:k=='grade'?a.grade.localeCompare(b.grade):(SIG[a.signal][2]-SIG[b.signal][2])||(vsAvg(a)-vsAvg(b)));
  $('grid').innerHTML=L.length?L.map(p=>{const s=SIG[p.signal]||SIG.collecting,d=Math.round(vsAvg(p)*100);return `<button class="card" data-id="${esc(p.id)}">
    ${pic(p,'thumb')}
    <span class="br">${esc(p.brand)} · ${esc(p.mat)} · ${esc(p.use)}</span><h3>${esc(p.model)}</h3>
    <span class="sig ${s[0]}">${s[1]}</span>
    <div class="pr"><strong class="num">${won(p.price)}</strong><span class="unit num">개당 ${won(p.unit)}</span></div>
    <span class="spec num">${p.qty}개입${p.avg?` · 1년 평균 대비 ${d>0?'+':''}${d}%`:''} · 등급 <span class="grade">${esc(p.grade)}</span>${alarms[p.id]?' · 알림 '+won(alarms[p.id]):''}${p.stale?' · 오늘 미확인':''}</span>
    <div class="tags">${(p.tags||[]).map(x=>`<span>#${esc(x)}</span>`).join('')}</div></button>`}).join(''):'<div class="empty">검색 결과가 없어요. 다른 모델명으로 찾아보세요.</div>';
}

const dlg=$('dlg');
$('grid').addEventListener('click',e=>{const c=e.target.closest('.card');if(c)open(P.find(p=>p.id==c.dataset.id))});
const close=()=>dlg.classList.remove('on');
$('dClose').onclick=close;dlg.addEventListener('click',e=>{if(e.target==dlg)close()});
document.addEventListener('keydown',e=>{if(e.key=='Escape')close()});

function open(p){
  if(!p)return;cur=p;
  $('dBrand').textContent=`${p.brand} · ${p.mat} · ${p.spd}`;$('dTitle').textContent=p.brand+' '+p.model;
  $('dKv').innerHTML=[['현재가',won(p.price)],['1년 평균',won(p.avg)],['1년 최저',won(p.min)],['1년 최고',won(p.max)]].map(x=>`<div><small>${x[0]}</small><b class="num">${x[1]}</b></div>`).join('');
  const s=p.signal;
  $('dAdv').innerHTML=`<b>콕시세 구매 제안</b><br>${s=='low'?'최근 1년 중 싼 편(하위 20%)입니다. 클럽 재고가 있다면 지금 쟁여두세요.':s=='high'?'최근 1년 중 비싼 편(상위 20%)입니다. 급하지 않다면 잠시 기다리세요.':s=='mid'?'평소 가격대입니다. 필요한 만큼만 사세요.':`가격 이력을 모으는 중입니다(${p.days||0}일). 2주가 지나면 저점·고점을 알려드려요.`}`+(p.low&&s!='collecting'?`<br>저점선 <b class="num">${won(p.low)}</b> 이하 · 고점선 <b class="num">${won(p.high)}</b> 이상`:'')+(p.box?`<br>25타 박스 최저: <b class="num">${won(p.box.price)}</b> (개당 ${won(p.box.unit)})`:'');
  $('dPic').innerHTML=pic(p,'dthumb');
  $('dDesc').textContent=p.desc||'';
  const of=p.offers||[];
  $('dOffers').innerHTML=of.length?`<h3 style="font-size:17px;margin-top:16px">최근 확인한 최저가 (${esc(p.checked||'')})</h3><ul class="offers">${of.map(o=>`<li><span>${esc(o.mall)}</span><b class="num">${won(o.price)}</b>${safeUrl(o.link)?`<a href="${esc(safeUrl(o.link))}" target="_blank" rel="noopener">구매하기</a>`:''}</li>`).join('')}</ul>`:'<p class="mine">오늘은 판매처를 확인하지 못해 마지막 수집 가격을 보여드려요.</p>';
  $('target').value=alarms[p.id]||Math.round((p.low||p.price*.93)/100)*100;
  showMine();dlg.classList.add('on');requestAnimationFrame(draw);
}
function showMine(){$('mine').textContent=alarms[cur.id]?`이 브라우저에 ${won(alarms[cur.id])} 알림이 저장돼 있어요. 실시간 저점 알림은 텔레그램 알림방에서 받을 수 있어요.`:'목표가를 저장해두면 현황판 카드에 표시돼요. (푸시 알림은 앱 출시 후 지원)'}
$('setA').onclick=()=>{const v=+$('target').value;if(!v||!cur)return;alarms[cur.id]=v;try{localStorage.setItem('kokAlarms',JSON.stringify(alarms))}catch(e){}showMine();render()};

const svg=$('chart');
function draw(){
  if(!cur||!dlg.classList.contains('on'))return;const W=svg.clientWidth,H=svg.clientHeight;if(!W)return;
  const h=cur.history||[];
  if(h.length<2){svg.innerHTML=`<text x="${W/2}" y="${H/2}" text-anchor="middle" font-size="15" fill="var(--mute)">가격 이력을 모으는 중이에요</text>`;return}
  const v=h.map(r=>r[1]),narrow=W<520,pad={l:narrow?10:64,r:16,t:16,b:30};
  const mn=Math.min(...v,cur.low||Infinity)*.98,mx=Math.max(...v,cur.high||0)*1.02;
  const x=i=>pad.l+i*(W-pad.l-pad.r)/(h.length-1),y=n=>pad.t+(mx-n)/(mx-mn)*(H-pad.t-pad.b);
  let g='';
  if(cur.low)g+=`<rect x="${pad.l}" y="${y(cur.low)}" width="${W-pad.l-pad.r}" height="${Math.max(0,H-pad.b-y(cur.low))}" fill="var(--low)" opacity=".08"/>`;
  if(cur.avg){g+=`<line x1="${pad.l}" x2="${W-pad.r}" y1="${y(cur.avg)}" y2="${y(cur.avg)}" stroke="var(--mute)" stroke-dasharray="4 4"/>`;
    if(!narrow)g+=`<text x="${pad.l-8}" y="${y(cur.avg)+4}" text-anchor="end" font-size="12" fill="var(--mute)">평균</text><text x="${pad.l-8}" y="${y(cur.low)+4}" text-anchor="end" font-size="12" fill="var(--low)">저점선</text>`}
  g+=`<polyline points="${h.map((r,i)=>x(i)+','+y(r[1])).join(' ')}" fill="none" stroke="var(--court)" stroke-width="2.5" stroke-linejoin="round"/>`;
  g+=`<circle cx="${x(h.length-1)}" cy="${y(v[v.length-1])}" r="6" fill="var(--cork)" stroke="var(--card)" stroke-width="2"/>`;
  const n=narrow?3:6;for(let k=0;k<n;k++){const i=Math.round(k*(h.length-1)/(n-1)),[yy,mm,dd]=h[i][0].split('-');g+=`<text x="${x(i)}" y="${H-8}" text-anchor="${k==0?'start':k==n-1?'end':'middle'}" font-size="12" fill="var(--mute)">${+mm}.${+dd}</text>`}
  svg.innerHTML=g;
}
const ro=new ResizeObserver(draw);ro.observe(svg);

function calcInit(){
  const boxed=P.filter(p=>p.box),cm=$('cModel');
  cm.innerHTML=boxed.map(p=>`<option value="${esc(p.id)}">${esc(p.brand)} ${esc(p.model)}</option>`).join('');
  const k=boxed.find(p=>p.id=='kbb-79');if(k)cm.value=k.id;
  cm.onchange=calc;$('cUse').oninput=calc;calc();
}
function calc(){
  const p=P.find(x=>x.id==$('cModel').value);if(!p)return;
  const n=Math.max(1,+$('cUse').value||0),yr=n*12,one=p.price*yr,box=p.box.price/(p.box.qty/12)*yr,save=one-box;
  $('cSave').textContent=save>0?won(save):'차이 없음';
  $('cList').innerHTML=[['1타씩 구매 (연 '+yr+'타)',won(one)],['25타 박스 구매',won(box)],['필요 박스 수 (연간)',Math.ceil(yr/(p.box.qty/12))+'박스'],['박스 개당 단가',won(p.box.unit)]].map(r=>`<li><span>${r[0]}</span><b class="num">${r[1]}</b></li>`).join('');
}
load();
}
