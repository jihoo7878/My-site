let viewedWeek=mondayOf(todayISO());
let selectedBlockId=null;
let selectedSlot=null;
let scheduleSlotClickSuppressedUntil=0;
let scheduleDurationOriginal=null;
let scheduleDurationDirty=false;
let clipboardBlock=null;
let pasteTarget=null;
let editingBlockId=null;
let modalAction=null;
let scheduleHistory={undo:[],redo:[],limit:30};
let toastTimer=null;

function save(){
  localStorage.setItem(KEY,JSON.stringify(data));
  render();
}

function minsToText(s){
  return `${Math.floor(s/60)}h ${String(s%60).padStart(2,'0')}m`;
}

function secToText(s){
  return [Math.floor(s/3600),Math.floor(s%3600/60),s%60]
    .map(x=>String(x).padStart(2,'0')).join(':');
}

function weekStart(){
  return mondayOf(todayISO());
}

function sumLogMinutes(logs,start,end){
  return logs
    .filter(log=>log.date>=start&&log.date<=end)
    .reduce((total,log)=>total+(Number(log.minutes)||0),0);
}

function sumLogs(start,end){
  return sumLogMinutes(data.logs,start,end);
}

function toast(t,duration=2100){
  const el=$('toast');
  el.textContent=t;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>el.classList.remove('show'),duration);
}

function scheduleHistorySnapshot(){
  return JSON.stringify({
    scheduleBlocks:data.scheduleBlocks,
    weeklyTasks:Array.isArray(data.weeklyTasks)?data.weeklyTasks:[]
  });
}

function updateScheduleHistoryButtons(){
  const undo=$('undoScheduleBtn');
  const redo=$('redoScheduleBtn');
  if(undo)undo.disabled=scheduleHistory.undo.length===0;
  if(redo)redo.disabled=scheduleHistory.redo.length===0;
}

function recordScheduleHistory(){
  scheduleHistory.undo.push(scheduleHistorySnapshot());
  if(scheduleHistory.undo.length>scheduleHistory.limit)scheduleHistory.undo.shift();
  scheduleHistory.redo=[];
  updateScheduleHistoryButtons();
}

function restoreScheduleHistory(snapshot){
  const state=JSON.parse(snapshot);
  data.scheduleBlocks=Array.isArray(state.scheduleBlocks)?state.scheduleBlocks:[];
  data.weeklyTasks=Array.isArray(state.weeklyTasks)?state.weeklyTasks:[];
  selectedBlockId=null;
  selectedSlot=null;
  pasteTarget=null;
  save();
  updateScheduleHistoryButtons();
}

function undoScheduleChange(){
  if(!scheduleHistory.undo.length)return;
  scheduleHistory.redo.push(scheduleHistorySnapshot());
  if(scheduleHistory.redo.length>scheduleHistory.limit)scheduleHistory.redo.shift();
  restoreScheduleHistory(scheduleHistory.undo.pop());
  toast('실행 취소되었습니다',1500);
}

function redoScheduleChange(){
  if(!scheduleHistory.redo.length)return;
  scheduleHistory.undo.push(scheduleHistorySnapshot());
  if(scheduleHistory.undo.length>scheduleHistory.limit)scheduleHistory.undo.shift();
  restoreScheduleHistory(scheduleHistory.redo.pop());
  toast('다시 실행되었습니다',1500);
}

function escapeHTML(s){
  return String(s??'').replace(/[&<>"']/g,c=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

/* 시간표 표시 범위 설정 */
function buildViewOptions(){
  let options='';

  for(let m=0;m<=1440;m+=30){
    options+=`<option value="${m}">${m===1440?'24:00':timeText(m)}</option>`;
  }

  $('viewStart').innerHTML=options;
  $('viewEnd').innerHTML=options;

  $('viewStart').value=String(data.scheduleView.start);
  $('viewEnd').value=String(data.scheduleView.end);
}

buildViewOptions();

function updateViewRange(){
  const start=Number($('viewStart').value);
  const end=Number($('viewEnd').value);

  if(end<=start){
    toast('종료 시간은 시작 시간보다 늦어야 합니다.');
    $('viewStart').value=String(data.scheduleView.start);
    $('viewEnd').value=String(data.scheduleView.end);
    return;
  }

  data.scheduleView={start,end};
  selectedSlot=null;
  selectedBlockId=null;
  pasteTarget=null;

  save();
}

$('viewStart').addEventListener('change',updateViewRange);
$('viewEnd').addEventListener('change',updateViewRange);

/* 시간표 */
function getWeekDates(){
  return Array.from({length:7},(_,i)=>dateOffset(viewedWeek,i));
}

function blocksForDate(date){
  const day=new Date(date+'T12:00:00').getDay();

  return data.scheduleBlocks.filter(b=>
    b.repeat?Number(b.day)===day:b.date===date
  );
}

function isPhoneSchedule(){
  return window.matchMedia('(max-width: 560px)').matches;
}

let schedulePhoneEditMode=false;

function getScheduleVisibleRange(){
  return {start:data.scheduleView.start,end:data.scheduleView.end};
}

function updatePhoneScheduleModeUI(){
  const phone=isPhoneSchedule();
  const scroll=$('scheduleScroll');
  const card=scroll?.closest('.card');
  const actions=$('schedulePhoneModeActions');
  if(!scroll||!card||!actions)return;

  actions.style.display=phone?'flex':'none';
  scroll.classList.toggle('phone-overview-mode',phone&&!schedulePhoneEditMode);
  scroll.classList.toggle('phone-edit-mode',phone&&schedulePhoneEditMode);
  card.classList.toggle('phone-schedule-overview',phone&&!schedulePhoneEditMode);
  card.classList.toggle('phone-schedule-edit',phone&&schedulePhoneEditMode);

  $('scheduleEditModeBtn').style.display=phone&&!schedulePhoneEditMode?'':'none';
  $('scheduleFinishEditBtn').style.display=phone&&schedulePhoneEditMode?'':'none';

  HOUR_HEIGHT=phone&&!schedulePhoneEditMode?20:32.4;
}

$('scheduleEditModeBtn').addEventListener('click',()=>{
  if(!isPhoneSchedule())return;
  schedulePhoneEditMode=true;
  selectedSlot=null;
  selectedBlockId=null;
  pasteTarget=null;
  updatePhoneScheduleModeUI();
  renderSchedule();
});

$('scheduleFinishEditBtn').addEventListener('click',()=>{
  if(!isPhoneSchedule())return;
  save();
  schedulePhoneEditMode=false;
  selectedSlot=null;
  selectedBlockId=null;
  pasteTarget=null;
  updatePhoneScheduleModeUI();
  renderSchedule();
  toast('시간표 변경 내용을 저장했어요.');
});

function getBlockVisibleRange(block){
  const {start,end}=getScheduleVisibleRange();

  const visibleStart=Math.max(block.start,start);
  const visibleEnd=Math.min(block.end,end);

  if(visibleEnd<=visibleStart)return null;

  return {
    top:(visibleStart-start)/HOUR*HOUR_HEIGHT,
    height:(visibleEnd-visibleStart)/HOUR*HOUR_HEIGHT
  };
}

let focusedScheduleDate=todayISO();

/* 현재 시각선을 오늘 날짜 열에 표시하고, 표시 범위가 바뀌면 위치를 갱신합니다. */
function updateCurrentTimeIndicator(){
  const today=todayISO();
  const todayColumn=document.querySelector('.day-column[data-date="'+today+'"]');
  document.querySelectorAll('.current-time-indicator').forEach(line=>{
    if(line.parentElement!==todayColumn)line.remove();
  });
  if(!todayColumn)return;

  const now=new Date();
  const currentMinute=now.getHours()*60+now.getMinutes();
  const {start,end}=getScheduleVisibleRange();
  let line=todayColumn.querySelector('.current-time-indicator');
  if(currentMinute<start||currentMinute>=end){
    line?.remove();
    return;
  }
  if(!line){
    line=document.createElement('div');
    line.className='current-time-indicator';
    line.setAttribute('aria-hidden','true');
    todayColumn.appendChild(line);
  }
  line.title='현재 시각 '+timeText(currentMinute);
  line.style.top=((currentMinute-start)/HOUR*HOUR_HEIGHT)+'px';
}

/* 주간 시간표 그리기 */

/* 시간표 영역: 가로 스와이프만 시간표를 이동시키고 세로 스와이프는 페이지에 맡김 */
function enableScheduleHorizontalSwipe(){
  const scroll=$('scheduleScroll');
  if(!scroll||scroll.dataset.horizontalSwipeReady)return;
  scroll.dataset.horizontalSwipeReady='1';

  /* iOS/Safari 및 Android 터치 대응: 빈 시간표 영역에서 좌우 스와이프 */
  let touchStartX=0,touchStartY=0,touchStartScroll=0,touchAxis=null,touchTracking=false;
  scroll.addEventListener('touchstart',e=>{
    if(e.touches.length!==1||e.target.closest('.schedule-block')){touchTracking=false;return;}
    const t=e.touches[0];
    touchStartX=t.clientX;
    touchStartY=t.clientY;
    touchStartScroll=scroll.scrollLeft;
    touchAxis=null;
    touchTracking=true;
  },{passive:true});
  scroll.addEventListener('touchmove',e=>{
    if(!touchTracking||e.touches.length!==1)return;
    const t=e.touches[0];
    const dx=t.clientX-touchStartX;
    const dy=t.clientY-touchStartY;
    if(!touchAxis){
      if(Math.max(Math.abs(dx),Math.abs(dy))<6)return;
      touchAxis=Math.abs(dx)>Math.abs(dy)?'x':'y';
    }
    if(touchAxis==='x'){
      scroll.scrollLeft=touchStartScroll-dx;
      if(e.cancelable)e.preventDefault();
    }else{
      touchTracking=false;
    }
  },{passive:false});
  const stopScheduleTouch=()=>{touchTracking=false;touchAxis=null;};
  scroll.addEventListener('touchend',stopScheduleTouch,{passive:true});
  scroll.addEventListener('touchcancel',stopScheduleTouch,{passive:true});

  /* 마우스/펜 입력 및 Pointer Events 지원 브라우저용 보조 처리 */
  scroll.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch')return;
    if(e.target.closest('.schedule-block'))return;
    const startX=e.clientX,startY=e.clientY,startScrollLeft=scroll.scrollLeft;
    let axis=null;
    const onMove=ev=>{
      const dx=ev.clientX-startX,dy=ev.clientY-startY;
      if(!axis){if(Math.max(Math.abs(dx),Math.abs(dy))<7)return;axis=Math.abs(dx)>Math.abs(dy)?'x':'y';}
      if(axis==='x'){scroll.scrollLeft=startScrollLeft-dx;if(ev.cancelable)ev.preventDefault();}
      else cleanup();
    };
    const cleanup=()=>{
      window.removeEventListener('pointermove',onMove);
      window.removeEventListener('pointerup',cleanup);
      window.removeEventListener('pointercancel',cleanup);
    };
    window.addEventListener('pointermove',onMove,{passive:false});
    window.addEventListener('pointerup',cleanup,{once:true});
    window.addEventListener('pointercancel',cleanup,{once:true});
  },{passive:true});
}

function blockDateForRender(block, fallbackDate){
  return block.repeat ? fallbackDate : (block.date||fallbackDate);
}

function getBlockProgress(block, date){
  const targetDate=blockDateForRender(block,date);
  const manuallyDone=!!block.doneDates?.[targetDate];
  if(manuallyDone)return {percent:100,minutes:block.end-block.start,planned:block.end-block.start,manual:true};
  if(block.type!=='study')return {percent:0,minutes:0,planned:block.end-block.start,manual:false};

  const intervals=[];
  data.logs.filter(log=>log.date===targetDate).forEach(log=>{
    if(Array.isArray(log.sessions)){
      log.sessions.forEach(seg=>{
        if(Number.isFinite(Number(seg.startMinute))&&Number.isFinite(Number(seg.endMinute))&&Number(seg.endMinute)>Number(seg.startMinute)){
          intervals.push([Number(seg.startMinute),Number(seg.endMinute)]);
        }
      });
    }else if(Number.isFinite(Number(log.startMinute))&&Number.isFinite(Number(log.endMinute))&&Number(log.endMinute)>Number(log.startMinute)){
      intervals.push([Number(log.startMinute),Number(log.endMinute)]);
    }
  });

  // 겹치는 기록 구간은 합쳐 한 번만 계산
  intervals.sort((a,b)=>a[0]-b[0]);
  const merged=[];
  intervals.forEach(([a,b])=>{
    const start=Math.max(a,block.start),end=Math.min(b,block.end);
    if(end<=start)return;
    const last=merged[merged.length-1];
    if(last&&start<=last[1])last[1]=Math.max(last[1],end);
    else merged.push([start,end]);
  });
  const minutes=merged.reduce((sum,[a,b])=>sum+b-a,0);
  const planned=block.end-block.start;
  return {percent:Math.min(100,Math.round(minutes/planned*100)),minutes:Math.min(planned,minutes),planned,manual:false};
}

function renderSchedule(){
  const grid=$('scheduleGrid');
  const weekDates=getWeekDates();
  const today=todayISO();
  if(!weekDates.includes(focusedScheduleDate)){
    focusedScheduleDate=weekDates.includes(today)?today:weekDates[0];
  }

  updatePhoneScheduleModeUI();
  const dates=weekDates;
  const {start:viewStart,end:viewEnd}=getScheduleVisibleRange();
  const totalHeight=(viewEnd-viewStart)/HOUR*HOUR_HEIGHT;

  const scroll=$('scheduleScroll');
  const previousLeft=scroll.scrollLeft;
  const previousTop=scroll.scrollTop;

  $('weekLabel').textContent=
    `${weekDates[0].replaceAll('-','.')} ~ ${weekDates[6].replaceAll('-','.')}`;

  grid.innerHTML='';

  const corner=document.createElement('div');
  corner.className='schedule-corner';
  grid.appendChild(corner);

  dates.forEach(date=>{
    const d=new Date(date+'T12:00:00');
    const head=document.createElement('div');

    head.className='schedule-day-head'+(date===today?' today':'')+(date===focusedScheduleDate?' is-focused':'');
    head.dataset.date=date;
    head.setAttribute('role','button');
    head.setAttribute('tabindex','0');
    head.setAttribute('aria-pressed',String(date===focusedScheduleDate));
    head.setAttribute('aria-label',`${date} 시간표 선택`);
    head.innerHTML=`
      <span>${DAY_NAMES[d.getDay()]}요일</span>
      <strong>${d.getMonth()+1}/${d.getDate()}</strong>
    `;
    const focusDay=()=>{
      focusedScheduleDate=date;
      selectedBlockId=null;
      selectedSlot=null;
      pasteTarget={date,start:960};
      grid.querySelectorAll('.schedule-day-head,.day-column').forEach(cell=>{
        const active=cell.dataset.date===date;
        cell.classList.toggle('is-focused',active);
        if(cell.classList.contains('schedule-day-head'))cell.setAttribute('aria-pressed',String(active));
      });
      const target=grid.querySelector('.day-column[data-date="'+date+'"]');
      if(target){
        const timeWidth=grid.querySelector('.time-column')?.offsetWidth||55;
        $('scheduleScroll').scrollTo({left:Math.max(0,target.offsetLeft-timeWidth),behavior:'smooth'});
      }
      renderSelection();
      if(typeof renderWeeklyTasks==='function')renderWeeklyTasks();
    };
    head.addEventListener('click',focusDay);
    head.addEventListener('keydown',event=>{
      if(event.key==='Enter'||event.key===' '){event.preventDefault();focusDay();}
    });

    grid.appendChild(head);
  });

  const timeCol=document.createElement('div');
  timeCol.className='time-column';
  timeCol.style.height=totalHeight+'px';

  for(let m=viewStart;m<viewEnd;m+=HOUR){
    const label=document.createElement('div');
    label.className='time-label';
    label.style.height=HOUR_HEIGHT+'px';
    label.innerHTML=`<span>${timeText(m)}</span>`;
    timeCol.appendChild(label);
  }

  grid.appendChild(timeCol);

  dates.forEach(date=>{
    const col=document.createElement('div');
    col.className='day-column'+(date===today?' today':'')+(date===focusedScheduleDate?' is-focused':'');
    col.dataset.date=date;
    col.style.height=totalHeight+'px';

    col.addEventListener('pointerdown',event=>{
      if(isPhoneSchedule()&&!schedulePhoneEditMode)return;
      if(event.button!==undefined&&event.button!==0)return;
      if(event.target.closest('.schedule-block'))return;
      if(event.pointerType==='touch'&&!schedulePhoneEditMode)return;

      const rect=col.getBoundingClientRect();
      const minuteAt=clientY=>clamp(viewStart+((clientY-rect.top)/HOUR_HEIGHT)*60,viewStart,viewEnd);
      const anchor=clamp(Math.round(minuteAt(event.clientY)/10)*10,viewStart,viewEnd-10);
      let active=false;
      let latestStart=anchor;
      let latestEnd=anchor+10;
      let marker=null;

      const onSelectionMove=moveEvent=>{
        const distance=Math.hypot(moveEvent.clientX-event.clientX,moveEvent.clientY-event.clientY);
        if(!active&&distance<5)return;
        active=true;
        moveEvent.preventDefault();
        const current=clamp(Math.round(minuteAt(moveEvent.clientY)/10)*10,viewStart,viewEnd);
        latestStart=clamp(Math.min(anchor,current),viewStart,viewEnd-10);
        latestEnd=clamp(Math.max(anchor,current),latestStart+10,viewEnd);
        if(!marker){
          marker=document.createElement('div');
          marker.className='slot-selection';
          col.appendChild(marker);
        }
        marker.style.top=((latestStart-viewStart)/HOUR*HOUR_HEIGHT)+'px';
        marker.style.height=((latestEnd-latestStart)/HOUR*HOUR_HEIGHT)+'px';
      };

      const finishSelection=upEvent=>{
        window.removeEventListener('pointermove',onSelectionMove);
        window.removeEventListener('pointerup',finishSelection);
        window.removeEventListener('pointercancel',cancelSelection);
        if(!active){marker?.remove();return;}
        upEvent.preventDefault();
        scheduleSlotClickSuppressedUntil=performance.now()+450;
        selectedBlockId=null;
        focusedScheduleDate=date;
        selectedSlot={date,start:latestStart,end:latestEnd};
        pasteTarget={date,start:latestStart};
        renderSchedule();
      };
      const cancelSelection=()=>{
        window.removeEventListener('pointermove',onSelectionMove);
        window.removeEventListener('pointerup',finishSelection);
        window.removeEventListener('pointercancel',cancelSelection);
        marker?.remove();
      };

      window.addEventListener('pointermove',onSelectionMove,{passive:false});
      window.addEventListener('pointerup',finishSelection);
      window.addEventListener('pointercancel',cancelSelection);
    });

    col.addEventListener('click',e=>{
      if(performance.now()<scheduleSlotClickSuppressedUntil)return;
      if(isPhoneSchedule()&&!schedulePhoneEditMode)return;
      if(e.target.closest('.schedule-block'))return;

      const rect=col.getBoundingClientRect();
      const y=clamp(e.clientY-rect.top,0,totalHeight);

      const row=Math.floor(y/HOUR_HEIGHT);
      const start=viewStart+row*HOUR;

      if(start>=viewEnd)return;

      selectedBlockId=null;
      focusedScheduleDate=date;
      selectedSlot={date,start,end:Math.min(viewEnd,start+60)};
      pasteTarget={date,start};

      renderSchedule();
    });

    if(selectedSlot&&selectedSlot.date===date){
      const selection=document.createElement('div');
      selection.className='slot-selection';

      const selectedEnd=Math.min(viewEnd,selectedSlot.end||selectedSlot.start+60);
      const selectionHeight=Math.max(
        0,(selectedEnd-selectedSlot.start)/HOUR*HOUR_HEIGHT
      );

      selection.style.top=
        ((selectedSlot.start-viewStart)/HOUR*HOUR_HEIGHT)+'px';

      selection.style.height=Math.max(0,selectionHeight)+'px';

      if(selectedSlot.start>=viewStart&&selectedSlot.start<viewEnd){
        col.appendChild(selection);
      }
    }

    blocksForDate(date).forEach(block=>{
      const visible=getBlockVisibleRange(block);
      if(!visible)return;

      const el=document.createElement('div');

      el.className=`schedule-block ${block.type||'study'}`+
        (selectedBlockId===block.id?' selected':'');

      el.dataset.id=block.id;
      el.style.top=visible.top+'px';
      el.style.height=visible.height+'px';
      const visibleStart=Math.max(block.start,viewStart);
      const minutesToNextHour=60-(visibleStart%60);
      el.style.setProperty('--schedule-hour-height',HOUR_HEIGHT+'px');
      el.style.setProperty('--schedule-first-hour-line',(minutesToNextHour/60*HOUR_HEIGHT)+'px');
      if(/^#[0-9a-fA-F]{6}$/.test(block.color||'')){
        const paletteColor=getSchedulePaletteColor(block.color);
        const socialYellow=String(block.subject||'').trim()==='사회'||String(block.subject||'').trim()==='통합사회';
        const displayColor=socialYellow&&paletteColor.toUpperCase()==='#E3C060'?'#F4A261':paletteColor;
        const cardColor=scheduleBlockBackgroundColor(displayColor);
        el.style.backgroundColor=cardColor;
        el.style.borderColor=cardColor+'99';
        el.style.setProperty('color','#ffffff','important');
      }

      const progress=getBlockProgress(block,date);
      const categoryLabel=block.type==='class'?'수업':block.type==='study'?'인강·자습':block.type==='personal'?'개인 일정':'기타';
      const occurrenceDone=!!block.doneDates?.[date];
      const statusMarkup=block.type==='study'
        ? `<div class="block-status"><input class="block-check" type="checkbox" data-block-check="${escapeHTML(block.id)}" data-occurrence-date="${date}" aria-label="${escapeHTML(block.title)} 완료 체크" ${occurrenceDone?'checked':''} ${isPhoneSchedule()&&!schedulePhoneEditMode?'disabled':''}></div>`
        : `<div class="block-status"><input class="block-check" type="checkbox" data-block-check="${escapeHTML(block.id)}" data-occurrence-date="${date}" aria-label="${escapeHTML(block.title)} 완료 체크" ${occurrenceDone?'checked':''} ${isPhoneSchedule()&&!schedulePhoneEditMode?'disabled':''}><span class="block-progress">${occurrenceDone?'완료':categoryLabel}</span></div>`;
      el.innerHTML=`
        ${block.subject?'<div class="schedule-block-subject">'+escapeHTML(block.subject)+'</div>':''}
        <div class="block-title">${escapeHTML(block.title)}</div>
        <div class="block-time">${timeText(block.start)}–${timeText(block.end)}</div>
        ${block.repeat?'<div class="block-repeat">↻ 매주 반복</div>':''}
        ${statusMarkup}
      `;
      const blockCheck=el.querySelector('[data-block-check]');
      blockCheck.addEventListener('pointerdown',e=>e.stopPropagation());
      blockCheck.addEventListener('click',e=>{
        e.stopPropagation();
        const target=data.scheduleBlocks.find(b=>b.id===block.id);
        if(!target)return;
        const occurrenceDate=blockCheck.dataset.occurrenceDate;
        recordScheduleHistory();
        target.doneDates=target.doneDates&&typeof target.doneDates==='object'?target.doneDates:{};
        if(blockCheck.checked)target.doneDates[occurrenceDate]=true;
        else delete target.doneDates[occurrenceDate];
        (data.weeklyTasks||[]).filter(task=>task.scheduleBlockId===target.id&&task.date===occurrenceDate)
          .forEach(task=>task.done=blockCheck.checked);
        save();
        toast(blockCheck.checked?'이 날짜의 일정을 완료로 표시했어요.':'이 날짜의 완료 표시를 해제했어요.');
      });

      /* 일정 선택 */
      el.addEventListener('click',e=>{
        if(isPhoneSchedule()&&!schedulePhoneEditMode)return;
        e.stopPropagation();

        selectedBlockId=block.id;
        selectedSlot=null;
        pasteTarget={date,start:block.start};

        document.querySelectorAll('.schedule-block')
          .forEach(x=>x.classList.remove('selected'));

        document.querySelectorAll('.slot-selection')
          .forEach(x=>x.remove());

        el.classList.add('selected');
        renderSelection();
      });

      /* 첫 터치/클릭은 선택만. 흰색 테두리가 활성화된 뒤의 드래그만 조정 */
      el.addEventListener('pointerdown',e=>{
        if(isPhoneSchedule()&&!schedulePhoneEditMode)return;
        if(e.button!==undefined&&e.button!==0)return;

        const alreadySelected=selectedBlockId===block.id && el.classList.contains('selected');
        selectedBlockId=block.id;
        selectedSlot=null;
        pasteTarget={date,start:block.start};
        document.querySelectorAll('.schedule-block').forEach(x=>x.classList.toggle('selected',x===el));
        document.querySelectorAll('.slot-selection').forEach(x=>x.remove());
        renderSelection();

        /* 아직 선택되지 않은 블록은 이번 동작에서 절대 움직이지 않음 */
        if(!alreadySelected)return;

        /* 선택된 블록: 상단 65% 이동 / 하단 35% 길이 조절 */
        const rect=el.getBoundingClientRect();
        const relativeY=e.clientY-rect.top;
        const mode=relativeY>=rect.height*0.65?'resize':'move';
        beginBlockGesture(e,block,mode,el);
      });

      col.appendChild(el);
    });

    grid.appendChild(col);
  });

  scroll.scrollLeft=previousLeft;
  scroll.scrollTop=previousTop;

  updateCurrentTimeIndicator();
  renderSelection();
  if(typeof renderWeeklyTasks==='function')renderWeeklyTasks();
}

setInterval(updateCurrentTimeIndicator,30000);

/* 선택 일정 및 선택 위치 표시 */
function renderSelection(){
  const area=$('scheduleSelected');
  const block=data.scheduleBlocks.find(b=>b.id===selectedBlockId);
  const info=block
    ? `${escapeHTML(block.title)} · ${timeText(block.start)}–${timeText(block.end)}${block.repeat?' · 매주 반복':''}`
    : selectedSlot
      ? `선택 위치: ${escapeHTML(selectedSlot.date)} · ${timeText(selectedSlot.start)}~${timeText(selectedSlot.end||selectedSlot.start+60)}`
      : focusedScheduleDate
        ? `선택한 요일: ${escapeHTML(focusedScheduleDate)}`
        : '일정을 선택하면 편집·복사·삭제할 수 있습니다.';

  area.innerHTML=`
    <span class="schedule-selected-info">${info}</span>
    <button class="mini" id="editSelectedBlock" ${block?'':'disabled'}>편집</button>
    <button class="mini" id="copyEventBtn" ${block?'':'disabled'}>복사</button>
    <button class="mini" id="pasteEventBtn" ${clipboardBlock?'':'disabled'}>붙여넣기</button>
    <button class="mini schedule-history-button" id="undoScheduleBtn" type="button" title="실행 취소 (Ctrl/⌘ Z)" aria-label="실행 취소" ${scheduleHistory.undo.length?'':'disabled'}>↶</button>
    <button class="mini schedule-history-button" id="redoScheduleBtn" type="button" title="다시 실행 (Ctrl/⌘ Y)" aria-label="다시 실행" ${scheduleHistory.redo.length?'':'disabled'}>↷</button>
    <button class="mini" id="deleteSelectedBlock" ${block?'':'disabled'}>삭제</button>
  `;

  if(block){
    $('editSelectedBlock').onclick=()=>openScheduleModal(block.id,{
      date:pasteTarget?.date||block.date||todayISO()
    });
    $('copyEventBtn').onclick=()=>copyScheduleBlock(block);
    $('deleteSelectedBlock').onclick=()=>{
      const message=block.repeat
        ?'매주 반복되는 이 일정을 전체 삭제할까요?'
        :'이 일정을 삭제할까요?';
      if(!confirm(message))return;
      recordScheduleHistory();
      data.scheduleBlocks=data.scheduleBlocks.filter(b=>b.id!==block.id);
      selectedBlockId=null;
      selectedSlot=null;
      pasteTarget=null;
      save();
      toast('일정을 삭제했어요.');
    };
  }
  $('pasteEventBtn').onclick=pasteScheduleBlock;
  $('undoScheduleBtn').onclick=undoScheduleChange;
  $('redoScheduleBtn').onclick=redoScheduleChange;
}

/* 복사 */
function copyScheduleBlock(block){
  clipboardBlock={
    title:block.title,
    subject:block.subject||'',
    start:block.start,
    end:block.end,
    type:block.type,
    color:block.color,
    repeat:!!block.repeat
  };

  $('pasteEventBtn').disabled=false;
  toast('일정을 복사했어요. 빈 시간대를 선택한 뒤 붙여넣으세요.');
}

/* 붙여넣기 */
function pasteScheduleBlock(){
  if(!clipboardBlock)return;

  const source=clipboardBlock;

  if(!pasteTarget&&!selectedSlot){
    toast('먼저 붙여넣을 시간대를 선택해 주세요.');
    return;
  }

  const date=selectedSlot?.date||pasteTarget?.date;
  const start=selectedSlot?.start??pasteTarget?.start??source.start;
  const duration=source.end-source.start;
  const end=start+duration;

  if(start<0||end>1440){
    toast('붙여넣을 수 있는 시간 범위를 벗어났어요.');
    return;
  }

  const day=new Date(date+'T12:00:00').getDay();

  const repeat=!!source.repeat;
  const copy={
    id:uid(),
    title:source.title,
    subject:source.subject||'',
    date:repeat?null:date,
    day,
    start,
    end,
    repeat,
    type:source.type||'study',
    color:source.color||'',
    doneDates:{}
  };

  recordScheduleHistory();
  data.scheduleBlocks.push(copy);

  selectedBlockId=copy.id;
  selectedSlot=null;
  pasteTarget={date,start};

  save();
  toast('일정을 붙여넣었어요.');
}

/* 일정 드래그: 포인터를 따라 이동하고 놓을 때 10분 단위·요일 칸에 맞춥니다. */
function beginBlockGesture(e,block,mode,element){
  if(e.button!==undefined&&e.button!==0)return;

  e.preventDefault();
  e.stopPropagation();

  const initialX=e.clientX;
  const initialY=e.clientY;
  const initialStart=block.start;
  const initialEnd=block.end;
  const initialDate=element.parentElement.dataset.date;
  const originalParent=element.parentElement;
  const initialRect=element.getBoundingClientRect();
  const pointerOffsetX=initialX-initialRect.left;
  const pointerOffsetY=initialY-initialRect.top;
  const originalStyle={
    position:element.style.position,left:element.style.left,right:element.style.right,
    top:element.style.top,width:element.style.width,height:element.style.height,
    zIndex:element.style.zIndex,pointerEvents:element.style.pointerEvents
  };
  const columns=mode==='move'
    ?[...document.querySelectorAll('.day-column')].map(col=>({col,rect:col.getBoundingClientRect()}))
    :[];

  let currentStart=initialStart;
  let currentEnd=initialEnd;
  let currentDate=initialDate;
  let moved=false;
  let floating=false;
  let placeholder=null;
  let pendingEvent=null;
  let dragFrame=0;

  element.classList.add('dragging');

  function applyMove(ev){
    if(!ev)return;
    const dx=ev.clientX-initialX;
    const dy=ev.clientY-initialY;
    if(Math.abs(dx)>4||Math.abs(dy)>4)moved=true;

    if(mode==='resize'){
      const delta=Math.round((dy/HOUR_HEIGHT*HOUR)/10)*10;
      currentEnd=clamp(initialEnd+delta,initialStart+10,1440);
      element.style.height=((currentEnd-currentStart)/HOUR*HOUR_HEIGHT)+'px';
    }else{
      const delta=Math.round((dy/HOUR_HEIGHT*HOUR)/10)*10;
      const duration=initialEnd-initialStart;
      currentStart=clamp(initialStart+delta,0,1440-duration);
      currentEnd=currentStart+duration;

      const target=columns.find(({rect})=>ev.clientX>=rect.left&&ev.clientX<=rect.right)?.col;
      if(target)currentDate=target.dataset.date;

      if(moved&&!floating){
        placeholder=document.createElement('div');
        placeholder.className='schedule-block-placeholder';
        placeholder.style.top=element.style.top;
        placeholder.style.height=element.style.height;
        originalParent.appendChild(placeholder);
        document.body.appendChild(element);
        element.style.position='fixed';
        element.style.left=(ev.clientX-pointerOffsetX)+'px';
        element.style.top=(ev.clientY-pointerOffsetY)+'px';
        element.style.right='auto';
        element.style.width=initialRect.width+'px';
        element.style.zIndex='1000';
        element.style.pointerEvents='none';
        floating=true;
      }else if(floating){
        element.style.left=(ev.clientX-pointerOffsetX)+'px';
        element.style.top=(ev.clientY-pointerOffsetY)+'px';
      }
    }

    const time=element.querySelector('.block-time');
    if(time)time.textContent=`${timeText(currentStart)}–${timeText(currentEnd)}`;
  }

  function onMove(ev){
    pendingEvent=ev;
    if(dragFrame)return;
    dragFrame=requestAnimationFrame(()=>{
      dragFrame=0;
      const latest=pendingEvent;
      pendingEvent=null;
      applyMove(latest);
    });
  }

  function restoreFloatingElement(target){
    if(!floating)return;
    target.appendChild(element);
    element.style.position=originalStyle.position;
    element.style.left=originalStyle.left;
    element.style.right=originalStyle.right;
    element.style.width=originalStyle.width;
    element.style.zIndex=originalStyle.zIndex;
    element.style.pointerEvents=originalStyle.pointerEvents;
    const visibleStart=Math.max(currentStart,data.scheduleView.start);
    const visibleEnd=Math.min(currentEnd,data.scheduleView.end);
    element.style.top=((visibleStart-data.scheduleView.start)/HOUR*HOUR_HEIGHT)+'px';
    element.style.height=Math.max(5,(visibleEnd-visibleStart)/HOUR*HOUR_HEIGHT)+'px';
    placeholder?.remove();
  }

  function onUp(ev){
    if(dragFrame){
      cancelAnimationFrame(dragFrame);
      dragFrame=0;
    }
    if(pendingEvent){
      applyMove(pendingEvent);
      pendingEvent=null;
    }
    if(ev&&Number.isFinite(ev.clientX)&&Number.isFinite(ev.clientY))applyMove(ev);

    window.removeEventListener('pointermove',onMove);
    window.removeEventListener('pointerup',onUp);
    window.removeEventListener('pointercancel',onUp);
    element.classList.remove('dragging');

    if(mode==='move'&&floating){
      const target=columns.find(({rect})=>ev&&ev.clientX>=rect.left&&ev.clientX<=rect.right)?.col||originalParent;
      currentDate=target.dataset.date||initialDate;
      restoreFloatingElement(target);
    }else if(mode==='move'&&placeholder){
      placeholder.remove();
    }

    if(moved){
      const index=data.scheduleBlocks.findIndex(b=>b.id===block.id);
      if(index!==-1){
        const updated={...data.scheduleBlocks[index],start:currentStart,end:currentEnd};
        if(mode==='move'){
          const newDay=new Date(currentDate+'T12:00:00').getDay();
          if(updated.repeat)updated.day=newDay;
          else{updated.date=currentDate;updated.day=newDay;}
        }
        const changed=updated.start!==data.scheduleBlocks[index].start||
          updated.end!==data.scheduleBlocks[index].end||
          updated.day!==data.scheduleBlocks[index].day||
          updated.date!==data.scheduleBlocks[index].date;
        if(changed)recordScheduleHistory();
        data.scheduleBlocks[index]=updated;
        selectedBlockId=updated.id;
        selectedSlot=null;
        pasteTarget={date:currentDate,start:currentStart};
        save();
      }
    }else{
      selectedBlockId=block.id;
      selectedSlot=null;
      pasteTarget={date:initialDate,start:block.start};
      renderSelection();
    }
  }

  window.addEventListener('pointermove',onMove);
  window.addEventListener('pointerup',onUp);
  window.addEventListener('pointercancel',onUp);
}
/* 일정 과목 선택: 기본 과목과 사용자가 추가한 과목 카테고리를 버튼으로 제공합니다. */
function renderScheduleSubjectOptions(selected=''){
  const container=$('scheduleSubjectOptions');
  if(!container)return;
  const base=['국어','수학','영어','한국사','사회','과학','제2외국어'];
  const excluded=new Set(['선택안함','독서와작문','미적분1','영어2','화학반응의세계','역학과에너지','행성우주과학','고급대수']);
  const normalize=subject=>String(subject||'').replace(/Ⅰ/g,'1').replace(/Ⅱ/g,'2').replace(/[\s|｜]/g,'').toLowerCase();
  const isExcluded=subject=>{
    const normalized=normalize(subject);
    return excluded.has(normalized)||(/[|｜]/.test(subject)&&['미적분','영어'].includes(normalized));
  };
  const subjects=base.filter(subject=>!isExcluded(subject));
  container.innerHTML=subjects.map(subject=>{
    const active=subject===selected;
    return `<button class="schedule-subject-chip${active?' active':''}" type="button" data-schedule-subject="${escapeHTML(subject)}" aria-pressed="${active}">${escapeHTML(subject)}</button>`;
  }).join('');
  container.querySelectorAll('[data-schedule-subject]').forEach(button=>{
    button.addEventListener('click',()=>{
      const value=button.dataset.scheduleSubject||'';
      $('scheduleSubject').value=value;
      container.querySelectorAll('[data-schedule-subject]').forEach(option=>{
        const active=(option.dataset.scheduleSubject||'')===value;
        option.classList.toggle('active',active);
        option.setAttribute('aria-pressed',String(active));
      });
    });
  });
}

/* 일정 색상 팔레트 */
const SCHEDULE_COLOR_MIGRATION={
  '#B49BEA':'#9D88D8','#A7C8F7':'#78A9E6','#AED7A7':'#82C183',
  '#F2D273':'#E3C060','#E59D9A':'#DB8B83','#E88BB0':'#D97FA5',
  '#A0A4E4':'#8591DC','#8DC9C3':'#75BDB5'
};
function getSchedulePaletteColor(color){
  const normalized=String(color||'').toUpperCase();
  return SCHEDULE_COLOR_MIGRATION[normalized]||color;
}

function scheduleBlockBackgroundColor(color){
  return /^#[0-9a-fA-F]{6}$/.test(String(color||''))?color:'#354b7c';
}

function renderScheduleColorOptions(selected='#9D88D8'){
  const container=$('scheduleColorOptions');
  if(!container)return;
  const preset=['#9D88D8','#78A9E6','#82C183','#E3C060','#DB8B83','#D97FA5','#8591DC','#75BDB5'];
  const custom=(Array.isArray(data.scheduleCustomColors)?data.scheduleCustomColors:[])
    .map(color=>String(color).toUpperCase())
    .filter(color=>/^#[0-9A-F]{6}$/.test(color)&&!preset.includes(color));
  const colors=[...new Set([...preset,...custom,...(selected?[String(selected).toUpperCase()]:[])])]
    .filter(color=>/^#[0-9A-F]{6}$/.test(color));
  container.innerHTML=colors.map(color=>{
    const active=color.toLowerCase()===String(selected||'').toLowerCase();
    const removable=custom.includes(color);
    return '<span class="schedule-color-item"><button class="schedule-color-swatch'+(active?' active':'')+'" type="button" data-schedule-color="'+color+'" style="--swatch-color:'+color+'" aria-label="색상 '+color+'" aria-pressed="'+active+'"></button>'+
      (removable?'<button class="schedule-color-remove" type="button" data-remove-schedule-color="'+color+'" aria-label="사용자 색상 '+color+' 삭제" title="사용자 색상 삭제">×</button>':'')+
      '</span>';
  }).join('');

  container.querySelectorAll('[data-schedule-color]').forEach(button=>{
    button.addEventListener('click',()=>{
      const color=button.dataset.scheduleColor;
      $('scheduleColor').value=color;
      renderScheduleColorOptions(color);
    });
  });
  container.querySelectorAll('[data-remove-schedule-color]').forEach(button=>{
    button.addEventListener('click',()=>{
      const color=button.dataset.removeScheduleColor.toLowerCase();
      data.scheduleCustomColors=(Array.isArray(data.scheduleCustomColors)?data.scheduleCustomColors:[])
        .filter(item=>String(item).toLowerCase()!==color);
      let next=$('scheduleColor').value;
      if(String(next).toLowerCase()===color){
        next=preset[0];
        $('scheduleColor').value=next;
      }
      renderScheduleColorOptions(next);
      save();
    });
  });
}

$('scheduleColor').addEventListener('change',()=>{
  const color=$('scheduleColor').value.toUpperCase();
  if(!/^#[0-9A-F]{6}$/.test(color))return;
  const preset=['#9D88D8','#78A9E6','#82C183','#E3C060','#DB8B83','#D97FA5','#8591DC','#75BDB5'];
  const custom=Array.isArray(data.scheduleCustomColors)?data.scheduleCustomColors:[];
  if(!preset.includes(color)&&!custom.some(item=>String(item).toUpperCase()===color)){
    custom.push(color);
    data.scheduleCustomColors=custom;
  }
  $('scheduleColor').value=color;
  renderScheduleColorOptions(color);
  save();
});

/* 소요 시간 입력과 빠른 선택 버튼을 동기화합니다. */
function setScheduleDuration(total,preserveExisting=false){
  const max=preserveExisting?1440:360;
  const minutes=clamp(Math.round(Number(total)/10)*10,10,max);
  const hours=Math.floor(minutes/60);
  const remainder=minutes%60;
  $('scheduleDurationHours').value=String(hours);
  $('scheduleDurationMinutes').value=String(remainder);
  $('scheduleDurationText').textContent=hours
    ?(remainder?`${hours}시간 ${remainder}분`:`${hours}시간`)
    :`${remainder}분`;
  $('scheduleDurationLegacyNote').hidden=!(preserveExisting&&minutes>360);
  document.querySelectorAll('[data-duration-minutes]').forEach(button=>{
    button.classList.toggle('active',Number(button.dataset.durationMinutes)===minutes);
  });
}

function syncScheduleDurationInputs(){
  scheduleDurationDirty=true;
  const hours=clamp(Number($('scheduleDurationHours').value)||0,0,6);
  const minutes=clamp(Math.round((Number($('scheduleDurationMinutes').value)||0)/10)*10,0,50);
  setScheduleDuration(Math.min(360,hours*60+minutes));
}

$('scheduleDurationHours').addEventListener('change',syncScheduleDurationInputs);
$('scheduleDurationMinutes').addEventListener('change',syncScheduleDurationInputs);
document.querySelectorAll('[data-duration-minutes]').forEach(button=>{
  button.addEventListener('click',()=>{
    scheduleDurationDirty=true;
    setScheduleDuration(Number(button.dataset.durationMinutes));
  });
});
$('scheduleDurationMinus').addEventListener('click',()=>{
  scheduleDurationDirty=true;
  const current=Number($('scheduleDurationHours').value)*60+Number($('scheduleDurationMinutes').value);
  setScheduleDuration(current-10);
});
$('scheduleDurationPlus').addEventListener('click',()=>{
  scheduleDurationDirty=true;
  const current=Number($('scheduleDurationHours').value)*60+Number($('scheduleDurationMinutes').value);
  setScheduleDuration(current+10);
});

/* 일정 모달 */

function openScheduleModal(id=null,defaults={}){
  editingBlockId=id;

  const block=id?data.scheduleBlocks.find(b=>b.id===id):null;

  $('scheduleModalTitle').textContent=block?'일정 편집':'일정 추가';

  const date=defaults.date||block?.date||todayISO();
  const day=block?.day??new Date(date+'T12:00:00').getDay();

  $('scheduleTitle').value=block?.title||'';
  $('scheduleDay').value=String(day);

  const start=block?.start??defaults.start??960;
  const end=block?.end??defaults.end??start+60;
  const existingDuration=Math.max(10,end-start);
  scheduleDurationOriginal=existingDuration>360?existingDuration:null;
  scheduleDurationDirty=false;
  $('scheduleStart').value=timeText(start);
  setScheduleDuration(existingDuration,existingDuration>360);

  $('scheduleType').value=block?.type||'study';
  $('scheduleSubject').value=block?.subject||'';
  renderScheduleSubjectOptions($('scheduleSubject').value);
  const defaultColors={class:'#78A9E6',study:'#9D88D8',personal:'#D97FA5',other:'#75BDB5'};
  $('scheduleColor').value=/^#[0-9a-fA-F]{6}$/.test(block?.color||'')
    ?getSchedulePaletteColor(block.color):(defaultColors[block?.type||'study']||'#9D88D8');
  renderScheduleColorOptions($('scheduleColor').value);

  const defaultRepeat=defaults.date?false:true;

  setScheduleRepeat(block?.repeat??defaultRepeat);

  $('scheduleDate').value=date;

  $('scheduleModalBack').style.display='grid';
}

function closeScheduleModal(){
  $('scheduleModalBack').style.display='none';
  editingBlockId=null;
}

function setScheduleRepeat(value){
  const repeat=String(value)==='true';
  $('scheduleRepeat').value=String(repeat);
  document.querySelectorAll('[data-schedule-repeat]').forEach(button=>{
    const active=button.dataset.scheduleRepeat===String(repeat);
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',String(active));
  });
  $('scheduleDateWrap').style.display=repeat?'none':'block';
}

document.querySelectorAll('[data-schedule-repeat]').forEach(button=>{
  button.addEventListener('click',()=>setScheduleRepeat(button.dataset.scheduleRepeat));
});

$('cancelSchedule').onclick=closeScheduleModal;

$('saveSchedule').onclick=()=>{
  const title=$('scheduleTitle').value.trim();
  const start=timeToMinutes($('scheduleStart').value);
  const enteredDuration=Number($('scheduleDurationHours').value)*60+Number($('scheduleDurationMinutes').value);
  const duration=scheduleDurationOriginal&&!scheduleDurationDirty
    ?scheduleDurationOriginal:clamp(Math.round(enteredDuration/10)*10,10,360);
  const end=start+duration;
  const repeat=$('scheduleRepeat').value==='true';
  const day=Number($('scheduleDay').value);
  const date=$('scheduleDate').value;

  if(!title)return toast('일정 이름을 입력해 주세요.');
  if(!Number.isFinite(start)||!Number.isFinite(end)){
    return toast('시작 시간과 종료 시간을 입력해 주세요.');
  }
  if(!Number.isFinite(duration)||duration<10)return toast('소요 시간을 10분 이상 설정해 주세요.');
  if(end>1440)return toast('일정은 자정을 넘길 수 없어요. 소요 시간을 줄여 주세요.');
  if(!repeat&&!date)return toast('날짜를 선택해 주세요.');

  const block={
    id:editingBlockId||uid(),
    title,
    start,
    end,
    day,
    date:repeat?null:date,
    repeat,
    type:$('scheduleType').value,
    subject:$('scheduleSubject').value||'',
    doneDates:editingBlockId?(data.scheduleBlocks.find(b=>b.id===editingBlockId)?.doneDates||{}):{},
    color:$('scheduleColor').value
  };

  recordScheduleHistory();
  if(editingBlockId){
    const index=data.scheduleBlocks.findIndex(b=>b.id===editingBlockId);
    if(index!==-1)data.scheduleBlocks[index]=block;
  }else{
    data.scheduleBlocks.push(block);
  }

  selectedBlockId=block.id;
  selectedSlot=null;

  const targetDate=repeat
    ?getWeekDates().find(d=>new Date(d+'T12:00:00').getDay()===day)||date
    :date;

  pasteTarget={date:targetDate,start};

  closeScheduleModal();
  save();
  toast('일정을 저장했어요.');
};

/* 일정 추가 버튼 */
$('addEventBtn').onclick=()=>{
  const date=selectedSlot?.date||focusedScheduleDate||todayISO();
  const start=selectedSlot?.start??960;

  openScheduleModal(null,{
    date,
    start,
    end:selectedSlot?.date===date&&selectedSlot?.end
      ?selectedSlot.end:Math.min(1440,start+60)
  });
};

/* 주간 이동 */
function changeWeek(offset){
  viewedWeek=dateOffset(viewedWeek,offset);
  selectedSlot=null;
  selectedBlockId=null;
  pasteTarget=null;
  renderSchedule();
}

$('prevWeek').onclick=()=>changeWeek(-7);
$('nextWeek').onclick=()=>changeWeek(7);

$('thisWeek').onclick=()=>{
  viewedWeek=mondayOf(todayISO());
  selectedSlot=null;
  selectedBlockId=null;
  pasteTarget=null;
  renderSchedule();
};

// 복사·붙여넣기 버튼은 renderSelection()에서 선택 영역에 함께 표시합니다.

function setActivePage(page){
  const valid=['home','weekly','learning','analytics','settings'];
  if(!valid.includes(page))page='home';
  document.querySelectorAll('[data-page]').forEach(btn=>btn.classList.toggle('active',btn.dataset.page===page));
  document.querySelectorAll('[data-page-view]').forEach(view=>view.classList.toggle('active',view.dataset.pageView===page));
  if(page==='weekly')requestAnimationFrame(()=>{if(typeof renderSchedule==='function')renderSchedule();});
  if(page==='analytics')requestAnimationFrame(()=>{if(typeof renderLearningAnalytics==='function')renderLearningAnalytics();});
  if(page==='settings'&&typeof renderMyPage==='function')renderMyPage();
  try{sessionStorage.setItem('study-flow-active-page',page);}catch(e){}
}
document.addEventListener('click',function handlePageNavigationClick(e){
  const nav=e.target.closest('[data-page]');
  if(nav)setActivePage(nav.dataset.page);
});

function renderMyPage(){
  const email=window.studyFlowAccountEmail||'로그인 계정';
  const profile=data.profile||{};
  $('myPageDisplayName').textContent=profile.nickname||email;
  $('myPageAvatar').textContent=Array.from(profile.nickname||profile.name||email)[0]?.toUpperCase()||'S';
  $('myPageUserId').textContent=window.studyFlowAccountId?`계정 ID · ${window.studyFlowAccountId.slice(0,8)}…`:'계정 정보';
  $('myPageNameSummary').textContent=profile.name||'미등록';
  $('myPageNicknameSummary').textContent=profile.nickname||'미등록';
  $('myPageGradeSummary').textContent=profile.grade||'미등록';
  const s=data.schoolTimetable||{};
  $('myPageSchoolSummary').textContent=s.schoolCode?`${s.schoolName} · ${s.grade}학년 ${s.className}반 · ${s.year}학년도 ${s.semester}학기`:'학교 정보를 등록해 주세요.';
  // 학습 환경 카드는 제거되었으므로 관련 DOM 업데이트도 수행하지 않음.
  $('myPageSyncStatus').textContent=$('syncStatus')?.textContent||'확인 중';
}

function openMyPageProfileEditor(){
  const profile=data.profile||{};
  const gradeOptions=PROFILE_GRADES.map(grade=>`<option value="${escapeHTML(grade)}">${escapeHTML(grade)}</option>`).join('');
  openModal('프로필 수정',`
    <div class="profile-modal-fields">
      <div><label class="muted" for="profileNameInput">이름</label><input class="field" id="profileNameInput" type="text" maxlength="40" autocomplete="name" value="${escapeHTML(profile.name||'')}" placeholder="이름"></div>
      <div><label class="muted" for="profileNicknameInput">닉네임</label><input class="field" id="profileNicknameInput" type="text" maxlength="30" value="${escapeHTML(profile.nickname||'')}" placeholder="닉네임"></div>
      <div><label class="muted" for="profileGradeInput">학년</label><select class="field" id="profileGradeInput"><option value="">학년 선택</option>${gradeOptions}</select></div>
    </div>
    <p class="muted" style="font-size:11px;margin:10px 0 0">저장한 닉네임은 마이페이지에 표시됩니다.</p>
  `,()=>{
    data.profile={
      name:$('profileNameInput').value.trim().slice(0,40),
      nickname:$('profileNicknameInput').value.trim().slice(0,30),
      grade:$('profileGradeInput').value||(PROFILE_LEGACY_GRADES.includes(profile.grade)?profile.grade:'')
    };
    closeModal();
    save();
    toast('프로필 정보를 저장했어요.');
  });
  $('profileGradeInput').value=PROFILE_GRADES.includes(profile.grade)?profile.grade:'';
}

// Profile editing is bound by auth-sync.js to the Supabase-backed editor.

/* 홈 화면 목표 표시 */
function renderHomeGoal(){
  const text=String(data.homeGoal||'').trim();
  const el=$('homeGoalText');
  const button=$('homeGoalButton');
  if(!el||!button)return;
  el.textContent=text||'목표를 입력하세요 +';
  button.setAttribute('aria-label',text?`목표: ${text}, 목표 수정`:'목표 설정');
}

/* 홈 화면 D-day 표시 */
function renderDday(){
  const item=data.dday&&typeof data.dday==='object'?data.dday:null;
  const button=$('ddayButton');
  if(!button)return;
  if(!item||!String(item.name||'').trim()||! /^\d{4}-\d{2}-\d{2}$/.test(item.date||'')){
    $('ddayCount').textContent='D-day';
    $('ddayName').textContent='D-day 설정 +';
    $('ddayDateLabel').textContent='날짜를 등록하세요';
    button.setAttribute('aria-label','D-day 설정');
    return;
  }
  const [y,m,d]=item.date.split('-').map(Number);
  const target=Date.UTC(y,m-1,d);
  const now=new Date();
  const today=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate());
  const diff=Math.round((target-today)/86400000);
  $('ddayCount').textContent=diff>0?`D-${String(diff).padStart(2,'0')}`:diff<0?`D+${String(Math.abs(diff)).padStart(2,'0')}`:'D-day';
  $('ddayName').textContent=String(item.name).trim();
  $('ddayDateLabel').textContent=item.date.replaceAll('-','.');
  button.setAttribute('aria-label',`${item.name}, ${$('ddayCount').textContent}, 날짜 수정`);
}

/* 주간 플래너 할 일: 시간표와 같은 요일 열에 일주일 전체를 표시합니다. */
function weeklyTasksForDate(date){
  const scheduled=blocksForDate(date).map(block=>{
    const linked=data.weeklyTasks.find(task=>task.scheduleBlockId===block.id&&task.date===date);
    return {
      key:linked?.id||`schedule-${block.id}-${date}`,
      title:block.title,subject:block.subject||'',date,
      start:block.start,end:block.end,done:!!block.doneDates?.[date],
      blockId:block.id,taskId:linked?.id||'',scheduled:true,removable:false
    };
  });
  const activeBlockIds=new Set(scheduled.map(item=>item.blockId));
  const standalone=(data.weeklyTasks||[])
    .filter(task=>task.date===date&&(!task.scheduleBlockId||!activeBlockIds.has(task.scheduleBlockId)))
    .map(task=>({
      key:task.id,title:task.title,subject:task.subject||'',date,
      start:Number.isFinite(Number(task.start))?Number(task.start):null,
      end:Number.isFinite(Number(task.end))?Number(task.end):null,
      done:!!task.done,blockId:'',taskId:task.id,scheduled:false,removable:true
    }));
  return [...scheduled,...standalone].sort((a,b)=>(a.start??1441)-(b.start??1441));
}

function renderWeeklyTasks(){
  const list=$('weeklyTaskList');
  if(!list)return;
  const dates=getWeekDates();
  const today=todayISO();
  const allDays=dates.map(date=>{
    const d=new Date(date+'T12:00:00');
    return {date,items:weeklyTasksForDate(date),day:DAY_NAMES[d.getDay()],current:date===today};
  });
  const phone=isPhoneSchedule();
  const activeDay=allDays.find(day=>day.date===focusedScheduleDate)||allDays.find(day=>day.date===today)||allDays[0];
  const visibleDays=phone?[activeDay]:allDays;
  const visibleTotal=visibleDays.reduce((sum,day)=>sum+day.items.length,0);
  const visibleDone=visibleDays.reduce((sum,day)=>sum+day.items.filter(item=>item.done).length,0);
  $('weeklyTaskDate').textContent=phone
    ?`${activeDay.date.replaceAll('-','.')} · ${activeDay.day}요일`
    :`${dates[0].replaceAll('-','.')} – ${dates[6].replaceAll('-','.')}`;
  $('weeklyTaskCount').textContent=phone
    ?`${visibleDone} / ${visibleTotal} 완료`
    :`${visibleDone} / ${visibleTotal} 완료`;

  const taskMarkup=item=>`
    <div class="weekly-task-row ${item.done?'done':''}">
      <input class="todo-check weekly-task-check" type="checkbox"
        data-weekly-task-check="${escapeHTML(item.key)}"
        data-weekly-task-block="${escapeHTML(item.blockId)}"
        data-weekly-task-id="${escapeHTML(item.taskId)}"
        data-weekly-task-date="${escapeHTML(item.date)}"
        ${item.done?'checked':''} aria-label="${escapeHTML(item.title)} 완료">
      <div class="weekly-task-copy">
        <strong>${escapeHTML(item.title)}</strong>
        <span>${item.start!==null&&item.end!==null?`${timeText(item.start)}–${timeText(item.end)} · `:''}${item.subject?escapeHTML(item.subject)+' · ':''}${item.scheduled?'시간표':'개별 할 일'}</span>
      </div>
      ${item.removable?`<button class="weekly-task-delete" type="button" data-weekly-task-delete="${escapeHTML(item.taskId)}" aria-label="할 일 삭제">×</button>`:''}
    </div>`;

  if(phone){
    list.innerHTML=`
      <div class="weekly-task-mobile-picker" role="group" aria-label="요일별 할 일">
        ${allDays.map(day=>{
          const d=new Date(day.date+'T12:00:00');
          const active=day.date===activeDay.date;
          return `<button class="weekly-task-mobile-day${active?' active':''}${day.current?' today':''}" type="button" data-weekly-task-select-date="${day.date}" aria-pressed="${active}"><span>${day.day}</span><strong>${d.getMonth()+1}/${d.getDate()}</strong></button>`;
        }).join('')}
      </div>
      <div class="weekly-task-mobile-list">
        ${activeDay.items.length?activeDay.items.map(taskMarkup).join(''):'<div class="weekly-task-empty">이 날에는 등록된 할 일이 없어요.</div>'}
      </div>`;
    list.querySelectorAll('[data-weekly-task-select-date]').forEach(button=>{
      button.addEventListener('click',()=>{
        const date=button.dataset.weeklyTaskSelectDate;
        focusedScheduleDate=date;
        selectedBlockId=null;
        selectedSlot=null;
        pasteTarget={date,start:960};
        renderSchedule();
      });
    });
  }else{
    list.innerHTML=`
      <div class="weekly-task-board">
        <div class="weekly-task-gutter weekly-task-gutter-head">요일</div>
        ${allDays.map(day=>{
          const d=new Date(day.date+'T12:00:00');
          return `<div class="weekly-task-day-head${day.current?' today':''}">
            <span>${day.day}${day.current?' · 오늘':''}</span>
            <strong>${d.getMonth()+1}/${d.getDate()}</strong>
          </div>`;
        }).join('')}
        <div class="weekly-task-gutter weekly-task-gutter-body">할 일</div>
        ${allDays.map(day=>`
          <div class="weekly-task-day" data-weekly-task-day="${day.date}">
            ${day.items.length?day.items.map(taskMarkup).join(''):'<div class="weekly-task-empty">없음</div>'}
          </div>
        `).join('')}
      </div>`;
  }

  list.querySelectorAll('[data-weekly-task-check]').forEach(input=>{
    input.addEventListener('change',()=>{
      const date=input.dataset.weeklyTaskDate;
      const blockId=input.dataset.weeklyTaskBlock;
      const taskId=input.dataset.weeklyTaskId;
      recordScheduleHistory();
      if(blockId){
        const block=data.scheduleBlocks.find(item=>item.id===blockId);
        if(block){
          block.doneDates=block.doneDates&&typeof block.doneDates==='object'?block.doneDates:{};
          if(input.checked)block.doneDates[date]=true;
          else delete block.doneDates[date];
        }
      }
      const task=(data.weeklyTasks||[]).find(item=>item.id===taskId);
      if(task)task.done=input.checked;
      save();
    });
  });
  list.querySelectorAll('[data-weekly-task-delete]').forEach(button=>{
    button.addEventListener('click',()=>{
      const taskId=button.dataset.weeklyTaskDelete;
      const task=data.weeklyTasks.find(item=>item.id===taskId);
      if(!task||!confirm(`“${task.title}” 할 일을 삭제할까요?`))return;
      recordScheduleHistory();
      data.weeklyTasks=data.weeklyTasks.filter(item=>item.id!==taskId);
      save();
    });
  });
}

function openWeeklyTaskModal(){
  const date=focusedScheduleDate||todayISO();
  const selected=selectedSlot?.date===date?selectedSlot:null;
  const start=selected?.start??960;
  let duration=Math.max(10,Math.min(360,selected?selected.end-selected.start:60));
  const subjectNames=['국어','수학','영어','한국사','사회','과학','제2외국어'];
  const updatePlacementHint=()=>{
    const hint=$('weeklyTaskPlaceHint');
    if(!$('weeklyTaskPlaceInSchedule').checked){
      hint.textContent='시간표에 배치하지 않고 할 일 목록에만 추가합니다.';
      return;
    }
    const taskStart=timeToMinutes($('weeklyTaskStart').value);
    const taskEnd=taskStart+duration;
    hint.textContent=`${timeText(taskStart)}–${timeText(taskEnd)} · ${$('weeklyTaskDurationText').textContent} 일정으로 배치합니다.`;
  };
  const updateDuration=value=>{
    duration=Math.max(10,Math.min(360,Math.round(Number(value)/10)*10));
    const hours=Math.floor(duration/60);
    const minutes=duration%60;
    $('weeklyTaskDurationHours').value=String(hours);
    $('weeklyTaskDurationMinutes').value=String(minutes);
    $('weeklyTaskDurationText').textContent=hours
      ?(minutes?`${hours}시간 ${minutes}분`:`${hours}시간`)
      :`${minutes}분`;
    document.querySelectorAll('[data-weekly-task-duration]').forEach(button=>{
      button.classList.toggle('active',Number(button.dataset.weeklyTaskDuration)===duration);
    });
    updatePlacementHint();
  };
  openModal('할 일 추가',`
    <label class="muted" for="weeklyTaskTitleInput">할 일</label>
    <input class="field" id="weeklyTaskTitleInput" maxlength="100" placeholder="예: 수학 문제 20개 풀기">
    <label class="muted" style="display:block;margin-top:12px">과목</label>
    <input type="hidden" id="weeklyTaskSubjectInput" value="">
    <div class="schedule-subject-picker weekly-task-subject-picker" id="weeklyTaskSubjectOptions" role="group" aria-label="과목 선택">
      ${subjectNames.map(subject=>`<button class="schedule-subject-chip" type="button" data-weekly-task-subject="${escapeHTML(subject)}" aria-pressed="false">${escapeHTML(subject)}</button>`).join('')}
    </div>
    <label class="weekly-task-place-option">
      <input class="todo-check" type="checkbox" id="weeklyTaskPlaceInSchedule" ${selected?'checked':''}>
      <span><strong>시간표에도 배치</strong><small>체크하면 일정 시작 시간과 소요 시간을 설정할 수 있어요.</small></span>
    </label>
    <div id="weeklyTaskScheduleSettings" style="display:${selected?'block':'none'}">
      <label class="muted" for="weeklyTaskStart">시작 시간</label>
      <input class="field" id="weeklyTaskStart" type="time" value="${timeText(start)}">
      <div class="schedule-duration-field" style="margin-top:12px">
        <label class="muted">소요 시간</label>
        <div class="schedule-duration-values">
          <label class="schedule-duration-input"><input class="field" id="weeklyTaskDurationHours" type="number" min="0" max="6" step="1" value="1" aria-label="소요 시간 시간"><span>시간</span></label>
          <label class="schedule-duration-input"><input class="field" id="weeklyTaskDurationMinutes" type="number" min="0" max="50" step="10" value="0" aria-label="소요 시간 분"><span>분</span></label>
          <span class="schedule-duration-summary" id="weeklyTaskDurationText">1시간</span>
        </div>
        <div class="schedule-duration-presets" role="group" aria-label="소요 시간 빠른 선택">
          <button class="schedule-duration-preset" type="button" data-weekly-task-duration="30">30분</button>
          <button class="schedule-duration-preset" type="button" data-weekly-task-duration="60">1시간</button>
          <button class="schedule-duration-preset" type="button" data-weekly-task-duration="90">1시간 30분</button>
          <button class="schedule-duration-preset" type="button" data-weekly-task-duration="120">2시간</button>
          <button class="schedule-duration-preset" type="button" data-weekly-task-duration="180">3시간</button>
          <button class="schedule-duration-preset" type="button" data-weekly-task-duration="240">4시간</button>
          <button class="schedule-duration-preset" type="button" data-weekly-task-duration="300">5시간</button>
          <button class="schedule-duration-preset" type="button" data-weekly-task-duration="360">6시간</button>
        </div>
        <div class="schedule-duration-stepper">
          <button class="mini" type="button" id="weeklyTaskDurationMinus" aria-label="소요 시간 10분 줄이기">− 10분</button>
          <span>10분 단위 · 최대 6시간</span>
          <button class="mini" type="button" id="weeklyTaskDurationPlus" aria-label="소요 시간 10분 늘리기">＋ 10분</button>
        </div>
      </div>
    </div>
    <p class="weekly-task-place-hint" id="weeklyTaskPlaceHint">${selected?`선택 구간 ${timeText(start)}–${timeText(start+duration)}에 추가합니다.`:'시간표에서 먼저 드래그한 구간이 있으면 그 시간에 배치해요. 없으면 16:00부터 설정한 시간으로 추가합니다.'}</p>
    <p class="muted weekly-task-date-hint">${date}에 추가됩니다.</p>
  `,()=>{
    const title=$('weeklyTaskTitleInput').value.trim();
    if(!title)return toast('할 일 내용을 입력해 주세요.');
    const subject=$('weeklyTaskSubjectInput').value;
    const placeInSchedule=$('weeklyTaskPlaceInSchedule').checked;
    const taskStart=placeInSchedule?timeToMinutes($('weeklyTaskStart').value):start;
    const taskEnd=taskStart+duration;
    if(placeInSchedule&&(!Number.isFinite(taskStart)||taskEnd>1440))return toast('일정이 자정을 넘지 않도록 시작 시간이나 소요 시간을 조정해 주세요.');
    const task={id:uid(),title,date,subject,done:false,createdAt:new Date().toISOString()};
    recordScheduleHistory();
    if(placeInSchedule){
      const blockId=uid();
      task.scheduleBlockId=blockId;
      task.start=taskStart;
      task.end=taskEnd;
      data.scheduleBlocks.push({
        id:blockId,title,start:taskStart,end:taskEnd,day:new Date(date+'T12:00:00').getDay(),
        date,repeat:false,type:'study',subject,doneDates:{},color:'#9D88D8'
      });
      selectedBlockId=blockId;
    }
    data.weeklyTasks.push(task);
    selectedSlot=null;
    pasteTarget={date,start:placeInSchedule?taskStart:start};
    closeModal();
    save();
    toast(placeInSchedule?'할 일을 시간표와 함께 추가했어요.':'할 일을 추가했어요.');
  });
  document.querySelectorAll('[data-weekly-task-subject]').forEach(button=>{
    button.addEventListener('click',()=>{
      const subject=button.dataset.weeklyTaskSubject;
      $('weeklyTaskSubjectInput').value=subject;
      document.querySelectorAll('[data-weekly-task-subject]').forEach(option=>{
        const active=option.dataset.weeklyTaskSubject===subject;
        option.classList.toggle('active',active);
        option.setAttribute('aria-pressed',String(active));
      });
    });
  });
  $('weeklyTaskPlaceInSchedule').addEventListener('change',event=>{
    $('weeklyTaskScheduleSettings').style.display=event.target.checked?'block':'none';
    updatePlacementHint();
  });
  $('weeklyTaskStart').addEventListener('input',updatePlacementHint);
  const syncDurationInputs=()=>{
    const hours=Math.max(0,Math.min(6,Number($('weeklyTaskDurationHours').value)||0));
    const minutes=Math.max(0,Math.min(50,Math.round((Number($('weeklyTaskDurationMinutes').value)||0)/10)*10));
    updateDuration(Math.min(360,hours*60+minutes));
  };
  $('weeklyTaskDurationHours').addEventListener('change',syncDurationInputs);
  $('weeklyTaskDurationMinutes').addEventListener('change',syncDurationInputs);
  document.querySelectorAll('[data-weekly-task-duration]').forEach(button=>{
    button.addEventListener('click',()=>updateDuration(Number(button.dataset.weeklyTaskDuration)));
  });
  $('weeklyTaskDurationMinus').addEventListener('click',()=>updateDuration(duration-10));
  $('weeklyTaskDurationPlus').addEventListener('click',()=>updateDuration(duration+10));
  updateDuration(duration);
}
$('addWeeklyTaskBtn').addEventListener('click',openWeeklyTaskModal);

/* 대시보드 렌더링 */
function render(){
  const today=todayISO();
  const start=weekStart();

  const todayM=sumLogs(today,today);
  const weekM=sumLogs(start,today);

  $('todayLabel').textContent=new Date().toLocaleDateString(
    'ko-KR',
    {year:'numeric',month:'long',day:'numeric',weekday:'long'}
  );
  renderHomeGoal();
  renderDday();

  if(typeof renderSchoolSummary==='function')renderSchoolSummary();
  // 홈 화면을 다시 표시하거나 계정 데이터를 불러온 뒤에도 저장된 학교 시간표를 복원
  if(typeof renderSchoolWeek==='function')renderSchoolWeek();
  if(typeof renderMyPage==='function'&&document.querySelector('[data-page-view="settings"].active'))renderMyPage();
  if(typeof renderLearningAnalytics==='function'&&document.querySelector('[data-page-view="analytics"].active'))renderLearningAnalytics();
  $('todayHours').textContent=minsToText(todayM);
  $('weekHours').textContent=minsToText(weekM);
  $('goalPercent').textContent=
    Math.round(weekM/(data.goal*60)*100)+'%';

  $('goalFoot').textContent=`목표 ${data.goal}시간`;
  const completedLectureCount=data.courses.reduce((sum,c)=>sum+c.completed,0);
  $('doneCount').textContent=completedLectureCount+'강';

  $('subjectsProgress').innerHTML=SUBJECTS.map(subject=>{
    const list=data.courses.filter(c=>c.subject===subject);
    const completed=list.reduce((sum,c)=>sum+c.completed,0);
    const total=list.reduce((sum,c)=>sum+c.total,0);
    const percent=total?Math.round(completed/total*100):0;

    return `
      <div class="subject">
        <div class="subject-top">
          <strong>${subject}</strong>
          <span>${completed}/${total}강 · ${percent}%</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${percent}%"></div>
        </div>

        ${list.length?list.map(course=>{
          const p=Math.round(course.completed/course.total*100);
          const finished=course.completed>=course.total;
          return `
            <div class="course-item">
              <div class="course-head">
                <div class="course-name">${escapeHTML(course.title)}</div>
                <div class="course-count">${course.completed}/${course.total}강</div>
              </div>
              <div class="course-progress">
                <div class="course-progress-fill" style="width:${p}%"></div>
              </div>
              <div class="course-bottom">
                <span class="course-percent">${finished?'완강 완료':`진도율 ${p}%`}</span>
                <div class="course-actions">
                  <button class="course-btn" data-course-minus="${escapeHTML(course.id)}"
                    ${course.completed===0?'disabled':''}>−1</button>
                  <button class="course-btn plus" data-course-plus="${escapeHTML(course.id)}"
                    ${finished?'disabled':''}>+1강 수강 완료</button>
                  <button class="course-btn" data-course-delete="${escapeHTML(course.id)}">삭제</button>
                </div>
              </div>
            </div>
          `;
        }).join(''):'<div class="course-empty">등록된 인강이 없습니다.</div>'}
      </div>
    `;
  }).join('');

  const chartDays=Array.from(
    {length:7},
    (_,i)=>dateOffset(today,i-6)
  );

  const vals=chartDays.map(d=>sumLogs(d,d));
  const max=Math.max(60,...vals);

  $('weeklyChart').innerHTML=chartDays.map((d,i)=>`
    <div class="bar-col">
      <div class="bar-number">${(vals[i]/60).toFixed(vals[i]%60?1:0)}</div>
      <div class="bar" style="height:${Math.max(2,vals[i]/max*100)}%"></div>
      <div class="bar-label">
        ${DAY_NAMES[new Date(d+'T12:00:00').getDay()]}
      </div>
    </div>
  `).join('');

  const recent=[...data.logs]
    .sort((a,b)=>(b.date+String(b.id)).localeCompare(a.date+String(a.id)))
    .slice(0,8);

  $('logTable').innerHTML=recent.length?recent.map(l=>`
    <tr>
      <td>${escapeHTML(l.date)}</td>
      <td><span class="tag">${escapeHTML(l.subject)}</span></td>
      <td>${escapeHTML(l.title||'자율 학습')}</td>
      <td>${Number(l.minutes)||0}분</td>
      <td><button class="mini" data-delete-log="${escapeHTML(l.id)}">삭제</button></td>
    </tr>
  `).join(''):`
    <tr>
      <td colspan="5" class="empty-state">
        아직 학습 기록이 없어요. 타이머를 시작하거나 직접 기록해 보세요.
      </td>
    </tr>
  `;

  renderCalendar();
  renderSchedule();
  renderGrades();
}

/* 학습 캘린더 날짜 선택 및 일정 등록 */
/* 일반 모달 */
function openModal(title,fields,action){
  $('modalTitle').textContent=title;
  $('modalBody').innerHTML=fields;
  modalAction=action;
  $('modalBack').style.display='grid';
}

function closeModal(){
  $('modalBack').style.display='none';
  modalAction=null;
}

$('cancelModal').onclick=closeModal;
$('saveModal').onclick=()=>{
  if(modalAction)modalAction();
};

/* 홈 화면 목표 등록 및 수정 */
$('homeGoalButton')?.addEventListener('click',()=>{
  const current=String(data.homeGoal||'');
  openModal('나의 목표 설정',`
    <label class="muted" for="homeGoalInput">홈 화면에 표시할 목표</label>
    <input class="field" id="homeGoalInput" type="text" maxlength="100" placeholder="예: 서울대 의예과, 수학 1등급, 순공 10시간 등" value="${escapeHTML(current)}">
    <p class="muted" style="font-size:11px;margin:9px 0 0">목표는 D-day 왼쪽에 표시되며, 언제든 수정할 수 있습니다.</p>
    ${current.trim()?'<button class="mini" type="button" id="homeGoalClearBtn" style="margin-top:12px">목표 지우기</button>':''}
  `,()=>{
    data.homeGoal=String($('homeGoalInput')?.value||'').trim();
    closeModal();save();toast(data.homeGoal?'목표를 저장했어요.':'목표를 지웠어요.');
  });
  const clear=$('homeGoalClearBtn');
  if(clear)clear.addEventListener('click',()=>{
    data.homeGoal='';closeModal();save();toast('목표를 지웠어요.');
  });
});

/* 홈 화면 D-day 등록 및 수정 */
$('ddayButton')?.addEventListener('click',()=>{
  const current=data.dday&&typeof data.dday==='object'?data.dday:{};
  const today=todayISO();
  openModal('D-day 설정',`
    <label class="muted" for="ddayNameInput">D-day 이름</label>
    <input class="field" id="ddayNameInput" type="text" maxlength="40" placeholder="예: 수능, 기말고사" value="${escapeHTML(String(current.name||''))}" required>
    <div style="margin-top:12px"><label class="muted" for="ddayDateInput">목표 날짜</label>
    <input class="field" id="ddayDateInput" type="date" value="${/^\d{4}-\d{2}-\d{2}$/.test(current.date||'')?current.date:today}" required></div>
    <p class="muted" style="font-size:11px;margin:9px 0 0">날짜를 저장하면 홈 화면에 남은 날짜가 표시됩니다.</p>
    ${current.name?'<button class="mini" type="button" id="ddayClearBtn" style="margin-top:12px">D-day 삭제</button>':''}
  `,()=>{
    const name=$('ddayNameInput')?.value.trim();
    const date=$('ddayDateInput')?.value;
    if(!name||!/^\d{4}-\d{2}-\d{2}$/.test(date||'')){toast('이름과 날짜를 입력해 주세요.');return;}
    data.dday={name,date};
    closeModal();save();toast('D-day를 저장했어요.');
  });
  const clear=$('ddayClearBtn');
  if(clear)clear.addEventListener('click',()=>{delete data.dday;closeModal();save();toast('D-day를 삭제했어요.');});
});

/* 이번 주 학습 목표 수정 */
$('editWeeklyGoal').addEventListener('click',()=>{
  openModal('이번 주 목표 시간 수정',`
    <label class="muted" for="weeklyGoalInput">일주일 목표 공부 시간</label>
    <div class="form-row" style="align-items:center">
      <input class="field" id="weeklyGoalInput" type="number" min="1" max="168" step="0.5" value="${Number(data.goal)||40}" inputmode="decimal" required>
      <span class="muted" style="white-space:nowrap">시간 / 주</span>
    </div>
    <div class="muted" style="font-size:11px">1~168시간 범위에서 0.5시간 단위로 설정할 수 있어요.</div>
  `,()=>{
    const input=$('weeklyGoalInput');
    const goal=Number(input.value);
    if(!Number.isFinite(goal)||goal<1||goal>168){
      toast('목표는 1~168시간 사이로 입력해 주세요.');
      input.focus();
      return;
    }
    data.goal=goal;
    closeModal();
    save();
    render();
    toast('이번 주 목표 시간을 변경했어요.');
  });
  setTimeout(()=>{$('weeklyGoalInput')?.focus();$('weeklyGoalInput')?.select();},0);
});

/* 인강 추가 */
$('addTaskBtn').textContent='＋ 인강 추가';
$('addTaskBtn').onclick=()=>openModal('인강 추가',`
  <label class="muted">과목</label>
  <select class="field" id="fSubject">
    ${SUBJECTS.map(subject=>`<option>${subject}</option>`).join('')}
  </select>

  <label class="muted" style="display:block;margin-top:12px">강의 제목</label>
  <input class="field" id="fTitle" placeholder="예: 미적분 개념 완성">

  <label class="muted" style="display:block;margin-top:12px">전체 강의 수</label>
  <input class="field" id="fTotal" type="number" min="1" max="1000" step="1" placeholder="예: 30">
  <p class="muted" style="font-size:10px;margin:7px 0 0">전체 강의 수를 입력하면 수강할 때마다 진도율이 자동으로 올라갑니다.</p>
`,()=>{
  const title=$('fTitle').value.trim();
  const total=Math.floor(Number($('fTotal').value));

  if(!title)return toast('강의 제목을 입력해 주세요.');
  if(!Number.isInteger(total)||total<1||total>1000){
    return toast('전체 강의 수를 1~1000 사이로 입력해 주세요.');
  }

  data.courses.push({
    id:uid(),
    subject:$('fSubject').value,
    title,
    total,
    completed:0
  });

  closeModal();
  save();
  toast('인강을 등록했어요.');
});

/* 학습 시간 직접 기록 */
$('manualLogBtn').onclick=()=>openModal('학습 시간 직접 기록',`
  <label class="muted">날짜</label>
  <input class="field" id="fDate" type="date" value="${todayISO()}">

  <label class="muted">과목</label>
  <select class="field" id="fSubject">
    ${SUBJECTS.map(s=>`<option>${s}</option>`).join('')}
  </select>

  <label class="muted">학습 내용</label>
  <input class="field" id="fTitle" placeholder="예: 수학 문제 풀이">

  <label class="muted">공부 시간 (분)</label>
  <input class="field" id="fMinutes" type="number" min="1" max="1440" placeholder="예: 50">
  <div class="form-row">
    <div style="flex:1"><label class="muted">시작 시간 (선택)</label><input class="field" id="fStartTime" type="time"></div>
    <div style="flex:1"><label class="muted">종료 시간 (선택)</label><input class="field" id="fEndTime" type="time"></div>
  </div>
  <div class="muted" style="font-size:11px">시간대를 입력하면 해당 시간표의 인강·자습 일정 완료율에 반영돼요.</div>
`,()=>{
  const m=Number($('fMinutes').value);

  if(!Number.isFinite(m)||m<1||m>1440){
    return toast('1~1440분 사이로 입력해 주세요.');
  }

  if(!$('fDate').value){
    return toast('날짜를 선택해 주세요.');
  }

  const logStart=$('fStartTime').value;
  const logEnd=$('fEndTime').value;
  if((logStart&&!logEnd)||(!logStart&&logEnd))return toast('시작 시간과 종료 시간을 모두 입력해 주세요.');
  if(logStart&&timeToMinutes(logEnd)<=timeToMinutes(logStart))return toast('종료 시간은 시작 시간보다 늦어야 해요.');
  const newLogId=uid();
  data.logs.push({
    id:newLogId,
    date:$('fDate').value,
    subject:$('fSubject').value,
    title:$('fTitle').value.trim(),
    minutes:m,
    metaPending:true,
    ...(logStart&&logEnd?{startMinute:timeToMinutes(logStart),endMinute:timeToMinutes(logEnd)}:{})
  });

  closeModal();
  save();
  showMetaReflection(newLogId);
});

/* 학습 항목 및 기록 삭제 */
document.addEventListener('click',function handleCourseAndLogDocumentClick(e){
  const plusId=e.target.dataset.coursePlus;
  const minusId=e.target.dataset.courseMinus;
  const deleteCourseId=e.target.dataset.courseDelete;

  if(plusId){
    const course=data.courses.find(c=>c.id===plusId);
    if(course&&course.completed<course.total){
      course.completed++;
      const justFinished=course.completed===course.total;
      save();
      if(justFinished){
        $('celebrateTitle').textContent='완강을 축하합니다!';
        $('celebrateMessage').textContent=`${course.title} · ${course.total}강을 모두 수강했어요!`;
        $('celebrateBack').style.display='grid';
      }else{
        toast(`${course.title} ${course.completed}강 수강 완료!`);
      }
    }
  }

  if(minusId){
    const course=data.courses.find(c=>c.id===minusId);
    if(course&&course.completed>0){
      course.completed--;
      save();
      toast('수강 진도를 1강 되돌렸어요.');
    }
  }

  if(deleteCourseId){
    const course=data.courses.find(c=>c.id===deleteCourseId);
    if(course&&confirm(`"${course.title}" 인강을 삭제할까요?`)){
      data.courses=data.courses.filter(c=>c.id!==deleteCourseId);
      save();
      toast('인강을 삭제했어요.');
    }
  }

  if(e.target.dataset.deleteTask){
    data.tasks=data.tasks.filter(t=>t.id!==e.target.dataset.deleteTask);
    save();
  }

  if(e.target.dataset.deleteLog){
    data.logs=data.logs.filter(l=>String(l.id)!==e.target.dataset.deleteLog);
    save();
  }
});

$('closeCelebrate').onclick=()=>{$('celebrateBack').style.display='none';};
$('celebrateBack').addEventListener('click',e=>{
  if(e.target===$('celebrateBack'))$('celebrateBack').style.display='none';
});

/* 타이머 */
function renderTimerSubjects(selected){
  const select=$('timerSubject'); if(!select)return;
  const subjects=Array.isArray(data.timerSubjects)&&data.timerSubjects.length?data.timerSubjects:['국어','수학','영어','사회','과학'];
  select.innerHTML=subjects.map(v=>`<option value="${escapeHTML(v)}">${escapeHTML(v)}</option>`).join('');
  select.value=subjects.includes(selected)?selected:(subjects.includes(select.value)?select.value:subjects[0]);
}
function editTimerSubject(index=null){
  const current=index===null?'':data.timerSubjects[index];
  openModal(index===null?'타이머 과목 추가':'타이머 과목 수정',`<label class="muted">과목 이름</label><input class="field" id="timerSubjectName" maxlength="20" value="${escapeHTML(current)}" placeholder="예: 한국사, 물리학">`,()=>{
    const name=$('timerSubjectName').value.trim(); if(!name)return toast('과목 이름을 입력해 주세요.');
    if(data.timerSubjects.some((v,i)=>v.toLowerCase()===name.toLowerCase()&&i!==index))return toast('이미 등록된 과목이에요.');
    if(index===null)data.timerSubjects.push(name); else {const old=data.timerSubjects[index];data.timerSubjects[index]=name;if(timer.subject===old)timer.subject=name;}
    save();openTimerSubjectManager();
  });
}
function openTimerSubjectManager(){
  const show=()=>{
    const rows=data.timerSubjects.map((v,i)=>`<div class="todo-category-manage-row"><span>${escapeHTML(v)}</span><div class="todo-inline-actions"><button class="mini" type="button" data-ts-edit="${i}">수정</button><button class="mini" type="button" data-ts-delete="${i}">삭제</button></div></div>`).join('');
    openModal('타이머 과목 관리',`<div>${rows||'<div class="todo-empty">등록된 과목이 없습니다.</div>'}</div><button class="btn primary" type="button" id="addTimerSubject" style="width:100%;margin-top:14px">＋ 과목 추가</button>`,()=>{closeModal();renderTimerSubjects(timer.subject);});
    $('addTimerSubject').onclick=()=>editTimerSubject();
    document.querySelectorAll('[data-ts-edit]').forEach(b=>b.onclick=()=>editTimerSubject(Number(b.dataset.tsEdit)));
    document.querySelectorAll('[data-ts-delete]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.tsDelete),v=data.timerSubjects[i];if(data.timerSubjects.length<=1)return toast('과목은 최소 1개 이상 필요해요.');if(timer.running&&timer.subject===v)return toast('타이머를 멈춘 뒤 삭제해 주세요.');if(!confirm(`'${v}' 과목을 삭제할까요? 기존 학습 기록은 유지됩니다.`))return;data.timerSubjects.splice(i,1);if(timer.subject===v)timer.subject=data.timerSubjects[0];save();show();renderTimerSubjects(timer.subject);});
  }; show();
}
let timer={
  running:false,
  started:0,
  elapsed:0,
  subject:'국어',
  interval:null,
  sessions:[]
};

const ACTIVE_TIMER_STORAGE_KEY='studyflow_active_timer_v1';
function persistActiveTimer(){
  try{
    localStorage.setItem(ACTIVE_TIMER_STORAGE_KEY,JSON.stringify({
      running:timer.running,started:timer.started,elapsed:timer.elapsed,
      subject:timer.subject,sessions:timer.sessions
    }));
  }catch(e){}
}
function clearPersistedActiveTimer(){
  try{localStorage.removeItem(ACTIVE_TIMER_STORAGE_KEY);}catch(e){}
}
function restoreActiveTimer(){
  try{
    const saved=JSON.parse(localStorage.getItem(ACTIVE_TIMER_STORAGE_KEY)||'null');
    if(!saved||typeof saved!=='object')return;
    timer.elapsed=Math.max(0,Number(saved.elapsed)||0);
    timer.started=Math.max(0,Number(saved.started)||0);
    timer.subject=String(saved.subject||timer.subject);
    timer.sessions=Array.isArray(saved.sessions)?saved.sessions.filter(s=>s&&Number(s.start)&&Number(s.end)): [];
    timer.running=!!saved.running&&timer.started>0;
    if(timer.running)timer.interval=setInterval(updateTimer,500);
  }catch(e){
    clearPersistedActiveTimer();
  }
}

function updateTimer(){
  const s=timer.elapsed+
    (timer.running?Math.max(0,Math.floor((Date.now()-timer.started)/1000)):0);
  $('timerDisplay').textContent=secToText(s);
}

function timerButtons(){
  $('timerStart').disabled=timer.running;
  $('timerPause').disabled=!timer.running;
  $('timerFinish').disabled=timer.elapsed===0&&!timer.running;

  $('timerStatus').textContent=
    timer.running?'측정 중':timer.elapsed?'일시정지':'대기 중';
}

$('timerStart').onclick=()=>{
  if(timer.running)return;

  timer.subject=$('timerSubject').value;
  timer.started=Date.now();
  timer.running=true;
  timer.interval=setInterval(updateTimer,500);
  persistActiveTimer();

  timerButtons();
};

$('timerPause').onclick=()=>{
  const segmentEnd=Date.now();
  timer.elapsed+=Math.floor((segmentEnd-timer.started)/1000);
  timer.sessions.push({start:timer.started,end:segmentEnd});
  timer.running=false;

  clearInterval(timer.interval);
  timer.interval=null;
  persistActiveTimer();
  updateTimer();
  timerButtons();
};

$('timerFinish').onclick=()=>{
  if(timer.running){
    const segmentEnd=Date.now();
    timer.elapsed+=Math.floor((segmentEnd-timer.started)/1000);
    timer.sessions.push({start:timer.started,end:segmentEnd});
    timer.running=false;
    clearInterval(timer.interval);
    timer.interval=null;
  }

  const m=Math.floor(timer.elapsed/60);

  let completedLogId=null;
  if(m>0){
    completedLogId=uid();
    const lastSession=timer.sessions[timer.sessions.length-1];
    const studyDate=studyRecordDate(new Date(lastSession?.end||Date.now()));
    data.logs.push({
      id:completedLogId,
      date:studyDate,
      subject:timer.subject,
      title:'타이머 학습',
      minutes:m,
      metaPending:true,
      sessions:timer.sessions.map(seg=>{
        const startDate=new Date(seg.start),endDate=new Date(seg.end);
        return {date:studyRecordDate(endDate),startMinute:startDate.getHours()*60+startDate.getMinutes(),endMinute:endDate.getHours()*60+endDate.getMinutes()+(endDate.getSeconds()>0?1:0)};
      }).filter(seg=>seg.endMinute>seg.startMinute)
    });

    save();
    toast(`${m}분 학습 기록을 저장했어요.`);
  }else{
    toast('1분 미만의 기록은 저장하지 않았어요.');
  }

  timer.elapsed=0;
  timer.sessions=[];
  clearPersistedActiveTimer();
  updateTimer();
  timerButtons();
  if(completedLogId)showMetaReflection(completedLogId);
};

$('manageTimerSubjects').onclick=openTimerSubjectManager;
renderTimerSubjects(timer.subject);

$('timerSubject').onchange=e=>{
  if(timer.running){
    toast('과목 변경은 타이머를 멈춘 뒤 해주세요.');
    e.target.value=timer.subject;
  }
};

/* 키보드 복사·붙여넣기 */
document.addEventListener('keydown',e=>{
  const tag=document.activeElement?.tagName;

  if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||document.activeElement?.isContentEditable)return;

  const weeklyView=document.querySelector('.page-view[data-page-view="weekly"]');
  const shortcut=e.ctrlKey||e.metaKey;
  const key=e.key.toLowerCase();
  if(weeklyView?.classList.contains('active')&&shortcut&&key==='z'){
    e.preventDefault();
    if(e.shiftKey)redoScheduleChange();
    else undoScheduleChange();
    return;
  }
  if(weeklyView?.classList.contains('active')&&shortcut&&key==='y'){
    e.preventDefault();
    redoScheduleChange();
    return;
  }

  if((e.key==='Delete'||e.key==='Backspace')&&weeklyView?.classList.contains('active')&&selectedBlockId){
    const deleteButton=$('deleteSelectedBlock');
    if(deleteButton&&!deleteButton.disabled){
      e.preventDefault();
      deleteButton.click();
      return;
    }
  }

  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='c'){
    const block=data.scheduleBlocks.find(b=>b.id===selectedBlockId);

    if(block){
      e.preventDefault();
      copyScheduleBlock(block);
    }
  }

  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='v'){
    if(clipboardBlock){
      e.preventDefault();
      pasteScheduleBlock();
    }
  }

  if(e.key==='Escape'){
    if($('metaReflectionBack').style.display==='grid')closeMetaReflection();
    closeModal();
    closeScheduleModal();
  }
});

/* 초기 실행 */
render();
timerButtons();

