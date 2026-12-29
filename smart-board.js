(function(){
  'use strict';
  var board, timer, refreshTimer, currentDay='', busy=false, authorized=false, resumeVideo=false;
  var cache={};
  function el(id){return document.getElementById(id)}
  function timeStamp(){return new Date().toLocaleString('zh-TW',{hour12:false})}
  function todayKey(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
  function setUpdated(kind,text){el('smart-board-'+kind+'-updated').textContent=text}
  function cached(kind){
    var data=cache[kind];return data&&data.day===todayKey()?data:null;
  }
  function save(kind,data){
    cache[kind]={day:todayKey(),at:timeStamp(),data:data};
  }
  function textNode(tag,value,className){var node=document.createElement(tag);node.textContent=value;if(className)node.className=className;return node}
  function showList(kind,items){
    var list=el('smart-board-'+kind);list.textContent='';
    if(!items.length){list.appendChild(textNode('li',kind==='calendar'?'今日沒有行程':'目前沒有待辦'));return}
    items.slice(0,30).forEach(function(item){
      var li=document.createElement('li');
      if(kind==='calendar'){
        li.appendChild(textNode('span',item.timeText||'全天','smart-board-time'));
        li.appendChild(textNode('span',item.title||'未命名行程'));
        if(item.location)li.appendChild(textNode('small',item.location,'smart-board-meta'));
      }else{
        li.appendChild(textNode('span',item.title||item.name||'未命名待辦'));
        if(item.dueText)li.appendChild(textNode('small',item.dueText,'smart-board-meta'));
      }
      list.appendChild(li);
    });
  }
  function show(kind,data,at,stale){
    if(kind==='weather'){
      var local=data&&data.locationId==='huatan';
      var current=local&&typeof data.temperature==='number'&&isFinite(data.temperature);
      el('smart-board-weather').textContent=current
        ?Math.round(data.temperature)+'°C · '+(data.description||'天氣資料')
        :'花壇鄉天氣尚未更新';
      var formatTemp=function(value){return typeof value==='number'&&isFinite(value)?Math.round(value)+'°C':'--°C'};
      el('smart-board-weather-high').textContent=formatTemp(local?data.temperatureMax:null);
      el('smart-board-weather-low').textContent=formatTemp(local?data.temperatureMin:null);
    }else showList(kind,kind==='calendar'?(data.events||[]):(data.tasks||[]));
    setUpdated(kind,(stale?'離線資料 · ':'最後更新 · ')+at);
  }
  function updateClock(){
    var now=new Date(),day=todayKey();
    el('smart-board-clock').textContent=now.toLocaleTimeString('zh-TW',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'});
    el('smart-board-date').textContent=now.toLocaleDateString('zh-TW',{year:'numeric',month:'long',day:'numeric',weekday:'long'});
    if(day!==currentDay){currentDay=day;if(!board.hidden)refreshBoard()}
  }
  function refreshBoard(){
    if(busy||board.hidden)return;
    if(!navigator.onLine){if(authorized)['calendar','tasks','weather'].forEach(function(kind){var old=cached(kind);if(old)show(kind,old.data,old.at,true)});else el('smart-board-status').textContent='離線中，請連線驗證後查看私人資訊。';return}
    busy=true;
    Promise.resolve(typeof ensureWebAccess==='function'?ensureWebAccess():false).then(function(ok){
      if(board.hidden)return null;
      if(!ok){authorized=false;cache={};el('smart-board-calendar').textContent='';el('smart-board-tasks').textContent='';el('smart-board-status').textContent='請先在帝國指揮所設定並驗證 API 連線。';return null}
      authorized=true;
      el('smart-board-status').textContent='';
      return Promise.all(['calendar','tasks','weather'].map(function(kind){
        var action=kind==='calendar'?'todayCalendar':(kind==='tasks'?'todayTasks':'smartBoardWeather');
        return apiGet({action:action},30000).then(function(data){
          if(!authorized||board.hidden)return;
          var at=timeStamp();save(kind,data);show(kind,data,at,false);
        }).catch(function(err){
          if(!authorized||board.hidden)return;
          if(typeof webVerifyIsAuthFailure==='function'&&webVerifyIsAuthFailure(err)){
            authorized=false;cache={};el('smart-board-calendar').textContent='';el('smart-board-tasks').textContent='';
            el('smart-board-status').textContent='請重新驗證帝國指揮所。';return;
          }
          var old=cached(kind);
          if(old)show(kind,old.data,old.at,true);
          else {if(kind==='weather'){el('smart-board-weather').textContent='天氣暫時無法取得';el('smart-board-weather-high').textContent='--°C';el('smart-board-weather-low').textContent='--°C';}
            else el('smart-board-'+kind).textContent='暫時無法取得資料';
            setUpdated(kind,'暫時無法取得資料');}
        });
      }));
    }).catch(function(){el('smart-board-status').textContent='資料讀取失敗，稍後會自動重試。'}).then(function(){busy=false},function(){busy=false});
  }
  function closeBoard(){board.hidden=true;authorized=false;el('smart-board-calendar').textContent='';el('smart-board-tasks').textContent='';clearInterval(timer);clearInterval(refreshTimer);timer=refreshTimer=null;var video=el('bg-video');if(video&&resumeVideo)video.play().catch(function(){});resumeVideo=false;el('smart-board-open').focus()}
  function openBoard(){
    board.hidden=false;currentDay=todayKey();
    var video=el('bg-video');resumeVideo=!!(video&&!video.paused);if(video)video.pause();
    updateClock();refreshBoard();
    timer=setInterval(updateClock,1000);refreshTimer=setInterval(refreshBoard,5*60*1000);
    el('smart-board-close').focus();
  }
  function init(){
    if(document.documentElement.classList.contains('war-room-standalone'))return;
    var button=textNode('button','◫ 智慧資訊看板');button.id='smart-board-open';button.type='button';button.addEventListener('click',openBoard);
    document.body.appendChild(button);
    board=document.createElement('section');board.id='smart-board';board.hidden=true;board.setAttribute('aria-label','王府智慧資訊看板');
    board.innerHTML='<div class="smart-board-shell"><header class="smart-board-head"><div><div class="smart-board-kicker">王府 · 智慧情報中心</div><h1>今日生活看板</h1></div><div class="smart-board-actions"><button id="smart-board-refresh" type="button">重新整理</button><button id="smart-board-close" type="button">返回指揮所</button></div></header><div id="smart-board-status" class="smart-board-notice" role="status"></div><main class="smart-board-grid"><section class="smart-board-card smart-board-clock-card"><h2>現在時間</h2><div id="smart-board-clock" class="smart-board-clock"></div><div id="smart-board-date" class="smart-board-date"></div></section><section class="smart-board-card"><h2>彰化縣花壇鄉天氣</h2><div id="smart-board-weather" class="smart-board-weather-main">讀取中…</div><div class="smart-board-weather-range"><div class="smart-board-weather-high"><span>↑ 今日最高溫</span><strong id="smart-board-weather-high">--°C</strong></div><div class="smart-board-weather-low"><span>↓ 今日最低溫</span><strong id="smart-board-weather-low">--°C</strong></div></div><div id="smart-board-weather-updated" class="smart-board-updated"></div></section><section class="smart-board-card"><h2>今日行程</h2><ul id="smart-board-calendar" class="smart-board-list"></ul><div id="smart-board-calendar-updated" class="smart-board-updated"></div></section><section class="smart-board-card"><h2>待辦事項</h2><ul id="smart-board-tasks" class="smart-board-list"></ul><div id="smart-board-tasks-updated" class="smart-board-updated"></div></section></main></div>';
    document.body.appendChild(board);
    el('smart-board-close').addEventListener('click',closeBoard);
    el('smart-board-refresh').addEventListener('click',refreshBoard);
    window.addEventListener('online',refreshBoard);
    window.addEventListener('offline',refreshBoard);
    document.addEventListener('visibilitychange',function(){if(!document.hidden&&!board.hidden){updateClock();refreshBoard()}});
    document.addEventListener('keydown',function(event){if(event.key==='Escape'&&!board.hidden)closeBoard()});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
