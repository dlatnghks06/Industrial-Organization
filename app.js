const $=id=>document.getElementById(id);
const fmt=x=>Number(x).toLocaleString('ko-KR',{maximumFractionDigits:3});
let worker, nextId=0, requests=new Map(), sectors=[], linkageData=[], rowChoices=[], cells=[], basket=[], result=null, sweepResults=[];

function text(tag,value,cls){
  const e=document.createElement(tag);
  e.textContent=value;
  if(cls)e.className=cls;
  return e;
}

function setStatus(msg, state='idle'){
  $('status').textContent=msg;
  const dot=$('status-dot');
  dot.className='dot '+(state==='ready'?'ready':state==='loading'?'loading':state==='error'?'error':'');
}

function call(type,payload){
  return new Promise((resolve,reject)=>{
    const id=++nextId;
    requests.set(id,{resolve,reject});
    worker.postMessage({id,type,payload});
  });
}

function startWorker(){
  worker=new Worker('./worker.js');
  worker.onmessage=({data:d})=>{
    if(d.type==='status'){setStatus(d.text,'loading');return;}
    const p=requests.get(d.id);
    if(!p)return;
    requests.delete(d.id);
    d.ok?p.resolve(d.result):p.reject(Error(d.error));
  };
  worker.onerror=e=>{
    for(const p of requests.values())p.reject(Error(e.message||'Worker 실행 오류'));
    requests.clear();
  };
}

function options(el,list){
  el.replaceChildren(...list.map(x=>{
    const o=document.createElement('option');
    o.value=x.code;
    o.textContent=x.code+' '+x.name;
    return o;
  }));
}

function invalidate(){
  result=null;
  sweepResults=[];
  $('results').hidden=true;
  $('sweep-rows').replaceChildren();
  $('sweep-status').textContent='';
  $('download-sweep').disabled=true;
}

// 사이드바 탭 전환
document.querySelectorAll('.nav-btn').forEach(btn=>{
  btn.onclick=()=>{
    document.querySelectorAll('.nav-btn').forEach(b=>b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p=>p.classList.remove('active'));
    btn.classList.add('active');
    $(btn.dataset.target).classList.add('active');
  };
});

const toggleIds=['sheet','row','sector','add','run','row-search','col-search','sector-search','amount','linkage-search','download-linkage'];

async function load(buffer, sourceLabel){
  invalidate();
  basket=[];
  renderBasket();
  for(const id of toggleIds)$(id).disabled=true;
  if(worker)worker.terminate();
  for(const p of requests.values())p.reject(Error('데이터 다시 로드'));
  requests.clear();
  startWorker();
  try{
    const info=await call('init',buffer);
    sectors=info.sectors;
    linkageData=info.linkage||[];
    options($('sector'),sectors);
    $('sector-search').value='';
    $('row-search').value='';
    $('col-search').value='';
    $('linkage-search').value='';
    $('sheet').replaceChildren(...info.sheets.map(s=>{const o=text('option',s);o.value=s;return o;}));
    $('validation').textContent=
      `파일 경로: ${sourceLabel}\n`+
      `분류 체계: ${info.classification} (${sectors.length}부문)\n`+
      `항등식 최대 잔차 (< 1e-7):\n`+
      JSON.stringify(info.residuals,null,2);
    for(const id of toggleIds)$(id).disabled=false;
    renderLinkage();
    await explore();
    setStatus(`준비 완료 · ${info.classification} · ${info.sheets.length}개 시트`, 'ready');
  }catch(e){
    setStatus('로드 실패: '+e.message, 'error');
  }
}

let exploreSeq=0;
async function explore(){
  const seq=++exploreSeq;
  try{
    const d=await call('explore',{sheet:$('sheet').value,row:$('row').value});
    if(seq!==exploreSeq)return;
    rowChoices=d.rows;
    filterRows(d.selected);
    cells=d.cells;
    $('unit').textContent='시트 단위: '+d.unit;
    $('explore-caption').textContent=$('sheet').value+' / 선택 행: '+d.selected+' '+d.name;
    renderCells();
  }catch(e){
    setStatus(e.message, 'error');
  }
}

function filterRows(selected){
  const q=$('row-search').value.trim();
  options($('row'),rowChoices.filter(r=>(r.code+' '+r.name).includes(q)));
  if([...$('row').options].some(o=>o.value===selected))$('row').value=selected;
}

function renderCells(){
  const q=$('col-search').value.trim();
  $('cells').replaceChildren(...cells.filter(c=>(c.code+' '+c.name).includes(q)).map(c=>{
    const tr=document.createElement('tr');
    tr.append(
      text('td',c.code),
      text('td',c.name),
      text('td',c.value===null?'빈 셀':typeof c.value==='number'?fmt(c.value):c.value,'num')
    );
    return tr;
  }));
}

function renderLinkage(){
  const q=$('linkage-search').value.trim();
  const filtered=linkageData.filter(item=>(item.code+' '+item.name).includes(q));
  $('linkage-rows').replaceChildren(...filtered.map(item=>{
    const tr=document.createElement('tr');
    const bHigh=item.backward>=1.0;
    const fHigh=item.forward>=1.0;
    let category='기초·독립형 (전방↓ 후방↓)';
    if(bHigh&&fHigh)category='중간수요적 제조형 (전방↑ 후방↑)';
    else if(bHigh&&!fHigh)category='최종수요적 제조형 (전방↓ 후방↑)';
    else if(!bHigh&&fHigh)category='중간수요적 원시산업형 (전방↑ 후방↓)';
    tr.append(
      text('td',item.code),
      text('td',item.name),
      text('td',item.backward.toFixed(3),'num'),
      text('td',item.forward.toFixed(3),'num'),
      text('td',category)
    );
    return tr;
  }));
}

$('sheet').onchange=()=>{$('row-search').value='';$('row').replaceChildren();explore();};
$('row').onchange=explore;
$('row-search').oninput=()=>{filterRows();if($('row').value)explore();else{$('cells').replaceChildren();$('explore-caption').textContent='일치하는 행이 없습니다.';}};
$('col-search').oninput=renderCells;
$('linkage-search').oninput=renderLinkage;
$('sector-search').oninput=()=>{const q=$('sector-search').value.trim();options($('sector'),sectors.filter(s=>(s.code+' '+s.name).includes(q)));};

function renderBasket(){
  $('basket').replaceChildren(...basket.map((s,i)=>{
    const li=text('li',`${s.code} ${s.name} · +${fmt(s.amount)} 백만원`);
    const b=text('button','제거');
    b.type='button';
    b.onclick=()=>{basket.splice(i,1);invalidate();renderBasket();};
    li.append(b);
    return li;
  }));
  $('sim-status').textContent=basket.length?`${basket.length}개 산업 충격 입력됨. [파급효과 계산 실행]을 클릭하세요.`:'분석할 산업과 수요 증가액을 추가하세요.';
}

$('scenario').onsubmit=e=>{
  e.preventDefault();
  const amount=Number($('amount').value);
  const s=sectors.find(s=>s.code===$('sector').value);
  if(!s||!Number.isFinite(amount)||amount<=0){
    $('sim-status').textContent='대상 산업과 양(+)의 증가액(백만원)을 확인하세요.';
    return;
  }
  basket.push({...s,amount});
  invalidate();
  renderBasket();
};

$('clear').onclick=()=>{basket=[];invalidate();renderBasket();};

$('run').onclick=async()=>{
  if(!basket.length){$('sim-status').textContent='시나리오를 먼저 추가하세요.';return;}
  const snapshot=basket.map(s=>({...s}));
  $('run').disabled=true;
  $('sim-status').textContent='행렬 연산 수행 중…';
  try{
    const r=await call('simulate',snapshot);
    if(JSON.stringify(snapshot)!==JSON.stringify(basket)){
      $('sim-status').textContent='입력이 변경되었습니다. 다시 계산하세요.';
      return;
    }
    result=r;
    renderResult();
    $('sim-status').textContent='계산 완료. 아래 분석 결과 및 배율 실험 도구를 확인하세요.';
  }catch(e){
    invalidate();
    $('sim-status').textContent='계산 실패: '+e.message;
  }finally{
    $('run').disabled=false;
  }
};

function renderReach(res){
  const threshold=Math.max(0,Number($('reach-threshold')?.value)||0);
  const aboveCount=res.rows.filter(r=>r.production>=threshold).length;
  const totalProd=res.production||1;
  let cum=0;
  const milestones=[0.5,0.8,0.9,1.0];
  let mIdx=0;
  const milestoneRows=[];
  for(let i=0;i<res.rows.length;i++){
    cum+=res.rows[i].production;
    const share=cum/totalProd;
    while(mIdx<milestones.length&&share>=milestones[mIdx]){
      milestoneRows.push({
        label:`누적 ${Math.round(milestones[mIdx]*100)}% 도달`,
        count:i+1,
        cumProd:cum,
        lastSector:`${res.rows[i].code} ${res.rows[i].name}`
      });
      mIdx++;
    }
  }
  $('reach-summary').textContent=
    `전체 ${res.rows.length}개 부문 중 생산유발액 ${fmt(threshold)} 백만원 이상 도달 산업: ${aboveCount}개 (${((aboveCount/res.rows.length)*100).toFixed(1)}%)`;
  $('reach-rows').replaceChildren(...milestoneRows.map(m=>{
    const tr=document.createElement('tr');
    tr.append(
      text('td',m.label),
      text('td',`${m.count}개 (${((m.count/res.rows.length)*100).toFixed(1)}%)`,'num'),
      text('td',fmt(m.cumProd),'num'),
      text('td',m.lastSector)
    );
    return tr;
  }));
}

function renderResult(){
  $('results').hidden=false;
  const cardSpecs=[
    ['최종수요 증가액',result.demand,'백만원'],
    ['총 생산유발액',result.production,'백만원'],
    ['총 수입유발액',result.imports,'백만원'],
    ['총 부가가치유발액',result.valueAdded,'백만원'],
    ['생산유발승수',result.multiplier,'배 (단위당)']
  ];
  $('cards').replaceChildren(...cardSpecs.map(([title,v,unit])=>{
    const d=document.createElement('div');
    d.className='card';
    d.append(text('div',title,'card-title'),text('strong',fmt(v)),text('span',unit));
    return d;
  }));
  renderReach(result);
  $('run-sweep').disabled=false;
  const max=Math.max(...result.rows.map(r=>r.production),1);
  $('bars').replaceChildren(...result.rows.slice(0,15).map(r=>{
    const d=text('div',`${r.code} ${r.name} · ${fmt(r.production)} 백만원`,'bar');
    const t=document.createElement('div');
    t.className='track';
    const f=document.createElement('div');
    f.className='fill';
    f.style.width=Math.max(0,r.production/max*100)+'%';
    t.append(f);
    d.append(t);
    return d;
  }));
  const totalProd=result.production||1;
  $('result-rows').replaceChildren(...result.rows.map(r=>{
    const tr=document.createElement('tr');
    const share=((r.production/totalProd)*100).toFixed(2)+'%';
    tr.append(
      text('td',r.code),
      text('td',r.name),
      text('td',fmt(r.production),'num'),
      text('td',fmt(r.imports),'num'),
      text('td',fmt(r.valueAdded),'num'),
      text('td',share,'num')
    );
    return tr;
  }));
}

$('reach-threshold').oninput=()=>{if(result)renderReach(result);};

$('run-sweep').onclick=async()=>{
  if(!basket.length){$('sweep-status').textContent='먼저 시나리오를 추가하세요.';return;}
  const minMult=Number($('sweep-min').value);
  const maxMult=Number($('sweep-max').value);
  const steps=Math.max(2,Math.min(20,parseInt($('sweep-steps').value,10)||5));
  const threshold=Math.max(0,Number($('reach-threshold').value)||0);
  if(!Number.isFinite(minMult)||!Number.isFinite(maxMult)||minMult<=0||maxMult<minMult){
    $('sweep-status').textContent='시작 배율은 0보다 크고 종료 배율 이상이어야 합니다.';
    return;
  }
  $('run-sweep').disabled=true;
  $('sweep-status').textContent='배율 구간 반복 계산 중…';
  sweepResults=[];
  try{
    for(let i=0;i<steps;i++){
      const ratio=steps===1?1:i/(steps-1);
      const mult=Number((minMult+(maxMult-minMult)*ratio).toFixed(4));
      const scaledBasket=basket.map(s=>({...s,amount:s.amount*mult}));
      const r=await call('simulate',scaledBasket);
      const aboveCount=r.rows.filter(row=>row.production>=threshold).length;
      sweepResults.push({
        mult,
        demand:r.demand,
        production:r.production,
        imports:r.imports,
        valueAdded:r.valueAdded,
        multiplier:r.multiplier,
        aboveCount
      });
    }
    $('sweep-rows').replaceChildren(...sweepResults.map(row=>{
      const tr=document.createElement('tr');
      tr.append(
        text('td',`${row.mult} 배`,'num'),
        text('td',fmt(row.demand),'num'),
        text('td',fmt(row.production),'num'),
        text('td',fmt(row.imports),'num'),
        text('td',fmt(row.valueAdded),'num'),
        text('td',`${row.multiplier.toFixed(3)} 배`,'num'),
        text('td',`${row.aboveCount} 개`,'num')
      );
      return tr;
    }));
    $('download-sweep').disabled=false;
    $('sweep-status').textContent=`${steps}단계 충격량 실험 완료.`;
  }catch(e){
    $('sweep-status').textContent='실험 실패: '+e.message;
  }finally{
    $('run-sweep').disabled=false;
  }
};

function csvCell(v){let s=String(v);if(/^[=+@-]/.test(s)&&typeof v!=='number')s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
function triggerCsv(filename, rows){
  const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');
  a.href=url;
  a.download=filename;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

$('download').onclick=()=>{
  if(!result)return;
  const rows=[
    ['산업코드','산업명','생산유발액_백만원','수입유발액_백만원','부가가치유발액_백만원'],
    ...result.rows.map(r=>[r.code,r.name,r.production,r.imports,r.valueAdded])
  ];
  triggerCsv(`io-2023-results-${sectors.length}sectors.csv`, rows);
};

$('download-sweep').onclick=()=>{
  if(!sweepResults.length)return;
  const rows=[
    ['충격배율_배','수요증가액_백만원','생산유발액_백만원','수입유발액_백만원','부가가치유발액_백만원','생산유발승수_배','기준선초과_산업수_개'],
    ...sweepResults.map(r=>[r.mult,r.demand,r.production,r.imports,r.valueAdded,r.multiplier,r.aboveCount])
  ];
  triggerCsv(`io-shock-sweep-${sectors.length}sectors.csv`, rows);
};

$('download-linkage').onclick=()=>{
  if(!linkageData.length)return;
  const rows=[
    ['산업코드','산업명','영향력계수_후방연쇄_지수','감응도계수_전방연쇄_지수'],
    ...linkageData.map(r=>[r.code,r.name,r.backward,r.forward])
  ];
  triggerCsv(`io-linkage-${sectors.length}sectors.csv`, rows);
};

$('load-preset').onclick=async()=>{
  const btn=$('load-preset');
  const path=$('preset-select').value;
  btn.disabled=true;
  btn.textContent='불러오는 중…';
  try{
    setStatus(`엑셀 파일(${path}) 내려받는 중…`, 'loading');
    const response=await fetch(path);
    if(!response.ok)throw Error(`파일을 찾을 수 없습니다 (HTTP ${response.status})`);
    await load(await response.arrayBuffer(), path);
  }catch(err){
    setStatus('준비 실패: '+err.message, 'error');
  }finally{
    btn.disabled=false;
    btn.textContent='자료 불러오기';
  }
};
