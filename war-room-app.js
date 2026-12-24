/* Standalone War Room runtime: deliberately has no dependency on index.html. */
(function(){
  'use strict';
  var API_DEFAULT='https://script.google.com/macros/s/AKfycbyShZS0LibQvIiZyxiag7oGLnL41XCrPBp4ti2IFaHSI3E8gP3iznxix0k7G6wkPgzq/exec';
  var API_URL=normalizeApi(localStorage.getItem('wealth_api_url')||'')||API_DEFAULT;
  var tabs={
    'war-roster':{title:'部隊陣容',load:loadWarRoster}
  };
  var currentTab='war-roster',lastLoaded={},busy=false;
  ['wealth_advisor_world_nas_v1','wealth_nasdaq100_valuation_v1','wealth_taiwan_valuation_v1','wealth_war_room_ytd_drawdown_v1','wealth_war_room_twse_after_hours_v1','wealth_war_room_taiwan_close_report_v1','wealth_war_room_us_close_report_v1'].forEach(function(key){localStorage.removeItem(key);});
  var content=document.getElementById('content'),status=document.getElementById('connection-status');
  function loadWarRoster(force){return window.warRosterModule.load(request,force,function(value){if(currentTab==='war-roster')setFreshness(value);},function(text,kind){if(currentTab==='war-roster')setStatus(text,kind);},function(){return currentTab==='war-roster';});}
  function normalizeApi(value){value=String(value||'').trim();return /script\.google\.com\/macros\/s\//i.test(value)?API_DEFAULT:value;}
  function esc(value){return String(value==null?'':value).replace(/[&<>"']/g,function(ch){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];});}
  function setStatus(text,kind){status.textContent=text;status.className='connection '+(kind||'pending');}
  function setFreshness(value){document.getElementById('freshness').textContent=value||'';}
  function dateText(value){if(!value)return '--';var date=new Date(value);return isNaN(date.getTime())?String(value):date.toLocaleString('zh-TW',{hour12:false});}
  function readCache(key){try{var item=JSON.parse(localStorage.getItem(key)||'null');return item&&item.data?item.data:null;}catch(e){return null;}}
  function writeCache(key,value){try{localStorage.setItem(key,JSON.stringify({savedAt:Date.now(),data:value}));}catch(e){}}
  function credentials(){return {token:localStorage.getItem('wealth_write_token')||'',session:sessionStorage.getItem('wealth_web_session_token')||''};}
  function authFresh(){var checked=Number(localStorage.getItem('wealth_web_verify_checked_at')||0);return localStorage.getItem('wealth_web_verify_status')==='ok'&&Date.now()-checked<7*24*60*60*1000;}
  function authError(message){var error=new Error(message);error.status=401;return error;}
  async function request(params,timeout){
    var auth=credentials();if(!auth.token)throw authError('尚未設定城門 WRITE_TOKEN');
    var query=Object.assign({},params,{token:auth.token,_ts:Date.now()});if(auth.session)query.sessionToken=auth.session;
    var controller=new AbortController(),timer=setTimeout(function(){controller.abort();},timeout||30000);
    try{
      var url=API_URL+'?'+Object.keys(query).map(function(key){return encodeURIComponent(key)+'='+encodeURIComponent(query[key]);}).join('&');
      var response=await fetch(url,{cache:'no-store',redirect:'follow',signal:controller.signal});
      var text=await response.text(),result;
      try{result=JSON.parse(text);}catch(e){throw new Error('API 回傳格式無法辨識（HTTP '+response.status+'）');}
      if(!response.ok||!result||result.ok===false){var error=new Error(result&&result.error||('API 讀取失敗 HTTP '+response.status));error.status=response.status;throw error;}
      return Object.prototype.hasOwnProperty.call(result,'data')?result.data:result;
    }catch(error){if(error.name==='AbortError')throw new Error('讀取逾時，請稍後重試');throw error;}finally{clearTimeout(timer);}
  }
  async function post(params,timeout){
    var auth=credentials();if(!auth.token)throw authError('尚未設定城門 WRITE_TOKEN');
    var payload=Object.assign({},params,{token:auth.token});if(auth.session)payload.sessionToken=auth.session;
    var controller=new AbortController(),timer=setTimeout(function(){controller.abort();},timeout||30000);
    try{var response=await fetch(API_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(payload),signal:controller.signal,redirect:'follow'});var result=await response.json();if(!response.ok||!result||result.ok===false)throw new Error(result&&result.error||'API 寫入失敗');return result.data||result;}finally{clearTimeout(timer);}
  }
  async function createSession(){
    var result;try{result=await request({action:'createWebSession'},15000);}catch(error){if(error.status!==404&&error.status!==405)throw error;result=await post({action:'createWebSession'},15000);}
    if(!result||!result.sessionToken)throw new Error('城門未回傳登入 Session');
    sessionStorage.setItem('wealth_web_session_token',String(result.sessionToken));localStorage.setItem('wealth_web_verify_status','ok');localStorage.setItem('wealth_web_verify_checked_at',String(Date.now()));localStorage.setItem('wealth_web_verify_message','城門驗證成功');
  }
  function startSessionRefresh(){if(window.warRoomSessionTimer)return;window.warRoomSessionTimer=setInterval(function(){if(document.visibilityState==='visible'&&credentials().token)createSession().catch(function(){});},4*60*60*1000);}
  async function authorize(){
    if(!credentials().token){renderLogin('尚未設定城門密碼，請使用主網站相同的 WRITE_TOKEN。');return false;}
    if(authFresh()&&credentials().session)return true;
    setStatus('城門驗證中','pending');
    try{await createSession();setStatus('城門已連線','ok');return true;}catch(error){localStorage.setItem('wealth_web_verify_status','err');localStorage.setItem('wealth_web_verify_message',error.message);setStatus('城門驗證需處理','err');renderLogin(error.message);return false;}
  }
  function renderLogin(message){content.innerHTML='<div class="auth-box"><h2>🔐 城門驗證</h2><p>'+esc(message||'請輸入與主網站相同的 API 網址與城門密碼。資料只保存在此瀏覽器，不會送到其他服務。')+'</p><label>Web App API 網址<input id="api-url" type="url" autocomplete="url" placeholder="https://script.google.com/macros/s/.../exec" value="'+esc(localStorage.getItem('wealth_api_url')||API_DEFAULT)+'"></label><label>城門密碼（WRITE_TOKEN）<input id="write-token" type="password" autocomplete="current-password" value="'+esc(localStorage.getItem('wealth_write_token')||'')+'"></label><button class="action" id="login-submit" type="button">驗證並進入</button><p class="sub">若主網站已登入，請確認兩個頁面位於相同網域；本頁會沿用既有瀏覽器 Session。</p></div>';document.getElementById('login-submit').onclick=async function(){localStorage.setItem('wealth_api_url',normalizeApi(document.getElementById('api-url').value)||API_DEFAULT);localStorage.setItem('wealth_write_token',document.getElementById('write-token').value.trim());API_URL=normalizeApi(localStorage.getItem('wealth_api_url'))||API_DEFAULT;this.disabled=true;var ok=await authorize();if(ok)selectTab(currentTab,true);};}
  function showError(error){if(error&&[401,403].includes(Number(error.status))){setStatus('城門驗證失效','err');renderLogin(error.message||'請重新驗證城門。');return;}setStatus('資料更新失敗','err');var old=content.querySelector('.notice.error');if(old)old.remove();content.insertAdjacentHTML('afterbegin','<div class="notice error">'+esc(error&&error.message||'讀取失敗')+'</div>');}
  function selectTab(tab,force){if(!tabs[tab])tab='war-roster';var previousTab=currentTab;currentTab=tab;document.querySelectorAll('.tabs button').forEach(function(button){button.classList.toggle('active',button.dataset.tab===tab);});document.getElementById('page-title').textContent=tabs[tab].title;history.replaceState(null,'','?tab='+encodeURIComponent(tab));if(!force&&previousTab===tab&&lastLoaded[tab])return;lastLoaded[tab]=true;tabs[tab].load(!!force).catch(function(error){if(currentTab===tab)showError(error);});}
  document.querySelector('.tabs').addEventListener('click',function(event){var button=event.target.closest('button[data-tab]');if(button&&this.contains(button))selectTab(button.dataset.tab,false);});
  document.getElementById('refresh-button').onclick=async function(){if(busy)return;busy=true;this.disabled=true;try{if(await authorize())selectTab(currentTab,true);}finally{busy=false;this.disabled=false;}};
  window.addEventListener('storage',function(event){if(event.key==='wealth_write_token'||event.key==='wealth_api_url'){API_URL=normalizeApi(localStorage.getItem('wealth_api_url'))||API_DEFAULT;setStatus('設定已更新','ok');}});
  var selected=new URLSearchParams(location.search).get('tab')||'war-roster';if(!tabs[selected]){selected='war-roster';history.replaceState(null,'','?tab=war-roster');}currentTab=selected;document.querySelector('[data-tab="'+selected+'"]').classList.add('active');document.getElementById('page-title').textContent=tabs[selected].title;
  authorize().then(function(ok){if(ok){setStatus('城門已連線','ok');startSessionRefresh();selectTab(selected,true);}});
})();
