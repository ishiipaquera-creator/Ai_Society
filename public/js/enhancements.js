/* AI Society feature upgrades: wishlist, header + collection search, per-dress size charts,
   rental availability check, inventory editor and customer order tracking. School-project demo only. */
(() => {
  const $ = (s, r=document) => r.querySelector(s);
  const $$ = (s, r=document) => [...r.querySelectorAll(s)];
  const saved = () => window.AISocietyUsers ? AISocietyUsers.getData('Wishlist', []) : [];
  const save = ids => { if(window.AISocietyUsers) AISocietyUsers.setData('Wishlist', ids); };
  const sizes = ['XS','S','M','L','XL'];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const norm = v => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const fmtDate = d => { const x = new Date(String(d).slice(0,10) + 'T00:00:00'); return isNaN(x) ? String(d) : x.toLocaleDateString('en-PH', {month:'short', day:'numeric', year:'numeric'}); };


  function addWishlistButtons(){
    $$('.product-card').forEach(card => {
      if ($('.wishlist-toggle',card)) return;
      const name = $('h3',card)?.textContent?.trim();
      const p = (window.products || []).find(x => x.name === name);
      if(!p) return;
      const b=document.createElement('button'); b.className='wishlist-toggle'; b.type='button';
      b.setAttribute('aria-label','Save to wishlist'); b.textContent=saved().includes(p.id)?'♥':'♡';
      if(saved().includes(p.id)) b.classList.add('saved');
      b.addEventListener('click',e=>{e.stopPropagation();let ids=saved();if(ids.includes(p.id)){ids=ids.filter(x=>x!==p.id);b.textContent='♡';b.classList.remove('saved');}else{ids.push(p.id);b.textContent='♥';b.classList.add('saved');}save(ids);if(window.showToast)showToast(ids.includes(p.id)?'Saved to your wishlist.':'Removed from wishlist.');if($('#wishlistProducts'))renderWishlist();});
      $('.product-photo',card)?.appendChild(b);
    });
  }
  function renderWishlist(){
    const host=$('#wishlistProducts'); if(!host)return;
    const ids=saved(); const list=(window.products||[]).filter(p=>ids.includes(p.id));
    host.innerHTML=list.length?list.map(p=>window.productCard(p)).join(''):'<div class="empty-state"><h3>No saved pieces yet.</h3><p class="muted">Tap the heart on a dress to keep it here.</p><a class="btn btn-dark" href="collection.html">Explore collection →</a></div>';
    addWishlistButtons();
  }
  function setupSearch(){
    const input=$('#productSearch'); if(!input)return;
    const filters=$$('.filter'); let active='All';
    const sort=$('#sortProducts');
    const q0=new URLSearchParams(location.search).get('q'); if(q0) input.value=q0;
    filters.forEach(b=>b.addEventListener('click',e=>{e.stopImmediatePropagation();active=b.dataset.filter;filters.forEach(x=>x.classList.toggle('active',x===b));run();},true));
    function run(){
      const terms=norm(input.value).split(/\s+/).filter(Boolean);
      let list=(window.products||[]).filter(p=>(active==='All'||p.category===active)&&terms.every(t=>norm([p.name,p.category,p.desc].join(' ')).includes(t)));
      if(sort?.value==='low')list.sort((a,b)=>a.price-b.price);if(sort?.value==='high')list.sort((a,b)=>b.price-a.price);
      const host=$('#allProducts');
      if(!list.length){
        host.innerHTML=`<div class="empty-state search-empty"><h3>No dress matches “${esc(input.value.trim())}”.</h3><p class="muted">Check the spelling, or try a colour or an occasion such as “wedding”.</p><button class="btn btn-dark" type="button" id="clearSearch">Show all pieces</button></div>`;
        $('#clearSearch').addEventListener('click',()=>{input.value='';active='All';filters.forEach(x=>x.classList.toggle('active',x.dataset.filter==='All'));run();input.focus();});
        return;
      }
      window.renderProducts('allProducts',list);addWishlistButtons();
    }
    input.addEventListener('input',run); sort?.addEventListener('change',e=>{e.stopImmediatePropagation();run();},true);
    // app.js re-renders the full catalogue after its API request; apply the search again afterwards.
    document.addEventListener('aisociety:ready',()=>{if(input.value.trim()||active!=='All')run();});
  }

  /* ---------- Search bar in the site header (every page) ---------- */
  function setupHeaderSearch(){
    const input=$('#siteSearch'),list=$('#siteSearchList'),form=$('#siteSearchForm');
    if(!input||input.dataset.ready)return; input.dataset.ready='1';
    let hits=[],active=-1;
    function find(q){
      const terms=norm(q).split(/\s+/).filter(Boolean); if(!terms.length)return [];
      const rank=p=>{const n=norm(p.name);return n.startsWith(terms[0])?0:n.split(' ').some(w=>w.startsWith(terms[0]))?1:n.includes(terms[0])?2:3;};
      return (window.products||[]).filter(p=>{const hay=norm([p.name,p.category,p.desc].join(' '));return terms.every(t=>hay.includes(t));})
        .sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name)).slice(0,6);
    }
    function close(){list.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');active=-1;}
    function mark(i){active=i;$$('li[role="option"]',list).forEach((li,n)=>li.setAttribute('aria-selected',n===i?'true':'false'));if(i>=0)input.setAttribute('aria-activedescendant','ss-'+hits[i].id);else input.removeAttribute('aria-activedescendant');}
    function render(){
      const q=input.value.trim(); if(!q){close();return;}
      hits=find(q);
      list.innerHTML=hits.length
        ? hits.map(p=>`<li role="option" id="ss-${p.id}" data-id="${p.id}" aria-selected="false"><img src="${esc(p.img)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"><span><strong>${esc(p.name)}</strong><small>${esc(p.category)} · ₱${Number(p.price).toLocaleString('en-PH')}</small></span></li>`).join('')+`<li class="search-all" data-all="1"><a href="collection.html?q=${encodeURIComponent(q)}">See all results for “${esc(q)}”</a></li>`
        : `<li class="search-none">No dress named “${esc(q)}”. <a href="collection.html">Browse the collection</a></li>`;
      list.hidden=false;input.setAttribute('aria-expanded','true');active=-1;
    }
    function choose(i){const p=hits[i];if(!p)return;close();input.value='';if(typeof window.openProductDetails==='function')window.openProductDetails(p.id);}
    function searchAll(){
      const q=input.value.trim(); if(!q)return; close();
      const page=$('#productSearch');
      if(page){page.value=q;page.dispatchEvent(new Event('input'));page.scrollIntoView({behavior:'smooth',block:'center'});}
      else location.href='collection.html?q='+encodeURIComponent(q);
    }
    input.addEventListener('input',render);
    input.addEventListener('focus',()=>{if(input.value.trim())render();});
    input.addEventListener('keydown',e=>{
      if(e.key==='ArrowDown'&&hits.length){e.preventDefault();if(list.hidden)render();mark((active+1)%hits.length);}
      else if(e.key==='ArrowUp'&&hits.length){e.preventDefault();mark((active-1+hits.length)%hits.length);}
      else if(e.key==='Escape'){close();}
    });
    form.addEventListener('submit',e=>{e.preventDefault();if(active>=0)choose(active);else searchAll();});
    list.addEventListener('mousedown',e=>{const li=e.target.closest('li[data-id]');if(li){e.preventDefault();choose(hits.findIndex(p=>p.id===Number(li.dataset.id)));}});
    document.addEventListener('click',e=>{if(!form.contains(e.target))close();});
  }
  /* ---------- Size chart for each dress (reads product.sizeChart from products.json) ---------- */
  const DEFAULT_CHART={unit:'in',columns:['Bust','Waist','Hips'],rows:{XS:[[30,32],[23,25],[33,35]],S:[[32,34],[25,27],[35,37]],M:[[34,36],[27,29],[37,39]],L:[[36,38],[29,31],[39,41]],XL:[[38,40],[31,33],[41,43]]}};
  const num=(n,unit)=>{const v=unit==='cm'?Math.round(n*2.54):n;return Number.isInteger(v)?String(v):String(+v.toFixed(1));};
  const cellText=(v,unit)=>Array.isArray(v)?num(v[0],unit)+'–'+num(v[1],unit):num(v,unit);
  function chartTable(chart,unit,selected){
    const rows=Object.entries(chart.rows);
    return `<table><thead><tr><th scope="col">Size</th>${chart.columns.map(c=>`<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(([size,vals])=>`<tr data-size="${esc(size)}" class="${size===selected?'is-selected':''}"><th scope="row">${esc(size)}</th>${vals.map(v=>`<td>${cellText(v,unit)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  function addSizeChart(id){
    const modal=$('#productModalContent'); if(!modal||$('.size-chart',modal))return;
    const p=(window.products||[]).find(x=>x.id===Number(id)); const select=$('#detailSize',modal); if(!p||!select)return;
    const chart=p.sizeChart||DEFAULT_CHART; let unit='in';
    const wrap=document.createElement('div'); wrap.className='size-chart';
    wrap.innerHTML=`<button type="button" class="size-chart-toggle" aria-expanded="false">Size chart <span aria-hidden="true">+</span></button><div class="size-chart-body" hidden><div class="size-chart-head"><strong>${esc(p.name)}</strong><div class="unit-switch" role="group" aria-label="Measurement units"><button type="button" data-unit="in" aria-pressed="true">in</button><button type="button" data-unit="cm" aria-pressed="false">cm</button></div></div><div class="size-chart-scroll" id="sizeChartTable"></div><p class="size-chart-note">Bust, waist and hips are body measurements. Length, shoulder, sleeve and inseam are measured on the garment. Between two sizes, choose the larger one. Measurements are approximate.</p></div>`;
    select.closest('label').insertAdjacentElement('afterend',wrap);
    const table=$('#sizeChartTable',wrap), body=$('.size-chart-body',wrap), toggle=$('.size-chart-toggle',wrap);
    const draw=()=>{table.innerHTML=chartTable(chart,unit,select.value);};
    draw();
    toggle.addEventListener('click',()=>{body.hidden=!body.hidden;toggle.setAttribute('aria-expanded',String(!body.hidden));$('span',toggle).textContent=body.hidden?'+':'−';});
    $$('.unit-switch button',wrap).forEach(b=>b.addEventListener('click',()=>{unit=b.dataset.unit;$$('.unit-switch button',wrap).forEach(x=>x.setAttribute('aria-pressed',String(x===b)));draw();}));
    const link=document.createElement('a'); link.className='avail-link';
    const setLink=()=>{link.href=`availability.html?product=${p.id}&size=${encodeURIComponent(select.value)}`;};
    link.textContent='Check rental availability'; setLink(); wrap.insertAdjacentElement('afterend',link);
    const dep=window.rentalSettings&&window.rentalSettings.depositPerItem; if(dep!=null){const note=document.createElement('p');note.className='fine-print deposit-note';note.innerHTML='A refundable deposit of '+peso0(dep)+' per piece is added at checkout. <a class="underlink" href="rental-terms.html">Rental terms</a>';link.insertAdjacentElement('afterend',note);}
    select.addEventListener('change',()=>{draw();setLink();});
  }
  function setupAvailability(){
    const form=$('#checkoutForm');if(!form)return;let approved=false,checking=false;
    const delivery=$('#deliveryDate'),event=$('#eventDate');
    const today=new Date();const localToday=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
    if(delivery)delivery.min=localToday;if(event)event.min=localToday;
    delivery?.addEventListener('change',()=>{if(event)event.min=delivery.value||localToday;});
    form.addEventListener('submit',async e=>{
      if(approved){approved=false;return;}
      const cartItems=window.AISocietyUsers?AISocietyUsers.getData('Cart',[]):[];
      const rentalItems=cartItems.filter(i=>(i.mode||'rent')!=='buy');
      if(!rentalItems.length)return;
      e.preventDefault();e.stopImmediatePropagation();
      if(checking)return;
      if(!delivery.value||!event.value||delivery.value>event.value){alert('Please choose a delivery/start date on or before your event/return date.');return;}
      checking=true;const btn=$('button[type="submit"]',form);const old=btn.textContent;btn.disabled=true;btn.textContent='Checking availability…';
      try{
        const res=await fetch('/api/availability',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({deliveryDate:delivery.value,eventDate:event.value,items:rentalItems.map(i=>({productId:i.id,size:i.size||'M',quantity:i.qty}))})});
        const data=await res.json();if(!res.ok||!data.success)throw new Error(data.message||'Could not check availability.');
        if(!data.available){const details=data.data.filter(x=>x.available<x.requested).map(x=>{const p=(window.products||[]).find(p=>p.id===x.productId);return `${p?.name||'Item'} (${x.size}): ${x.available} available`;}).join('\n');alert('Some selected pieces are not available for those dates:\n'+details+'\nPlease adjust your bag or dates.');return;}
        approved=true;form.requestSubmit();
      }catch(err){alert(err.message+' Please ensure the website server is running.');}
      finally{checking=false;btn.disabled=false;btn.textContent=old;}
    },true);
  }
  const peso0=n=>'₱'+Number(n||0).toLocaleString('en-PH');
  function moneyBlock(o){
    const pieces=o.items.reduce((n,i)=>n+i.quantity,0), days=(a,b)=>Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/86400000);
    const labels={'Awaiting payment':'waiting for payment','Held':'held until your dress is back and checked','Refunded':'refunded','Partly refunded':'partly refunded, '+peso0(o.depositDeduction)+' kept','Kept':'kept'};
    let html='<h4>Payment</h4><p>Rental fee: '+peso0(o.total)+'</p>';
    if(o.deposit)html+='<p>Refundable deposit: '+peso0(o.deposit)+(o.depositStatus?' <span class="muted">('+esc(labels[o.depositStatus]||o.depositStatus)+')</span>':'')+'</p>';
    if(o.lateFee>0)html+='<p class="late-note">Late fee: '+peso0(o.lateFee)+' ('+o.lateDays+(o.lateDays===1?' day':' days')+' late, taken from your deposit first)</p>';
    else if(['Out for delivery','Rented'].includes(o.status)&&o.today>o.eventDate){const d=days(o.eventDate,o.today);html+='<p class="late-note">Overdue by '+d+(d===1?' day':' days')+'. Late fee so far: '+peso0(d*o.lateFeePerDay*pieces)+'. Please return the dress as soon as you can.</p>';}
    return html+'<p><strong>Total due: '+peso0(o.amountDue)+'</strong></p>';
  }
  function setupTracking(){
    const form=$('#trackForm');if(!form)return;
    const num=$('#trackNumber'),email=$('#trackEmail'),msg=$('#trackMessage'),result=$('#trackResult');
    const steps=[['Pending confirmation','We have your request and will confirm availability.'],['Confirmed','Your pieces and dates are confirmed.'],['Preparing','We are getting your pieces ready.'],['Out for delivery','Your order is on its way to you.'],['Rented','Enjoy your rental until the return date.'],['Returned','We have received your pieces back.'],['Completed','All done. Thank you for renting with AI Society.']];
    const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'null');}catch(e){return null;}};
    const me=read('aiSocietyCurrentUser'),last=(window.AISocietyUsers?AISocietyUsers.getData('LastOrder',null):null),mine=(window.AISocietyUsers?AISocietyUsers.getData('MyOrders',[]):[]);
    const wanted=new URLSearchParams(location.search).get('order');
    num.value=wanted||last?.number||'';
    const known=mine.find(o=>o.number===num.value);
    email.value=known?.email||me?.email||'';
    async function lookup(){
      msg.textContent='Looking up your order…';result.hidden=true;
      try{
        const r=await fetch('/api/track-order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderNumber:num.value,email:email.value})});
        const d=await r.json();if(!r.ok)throw new Error(d.message);
        const o=d.data,idx=steps.findIndex(s=>s[0]===o.status),cancelled=o.status==='Cancelled';
        const when={};(o.history||[]).forEach(h=>{when[h.status]=h.at;});
        result.innerHTML=`<h3>Order ${esc(o.orderNumber)}</h3><p class="muted">Placed ${fmtDate(o.createdAt)} · Delivery or start ${fmtDate(o.deliveryDate)} · Event or return ${fmtDate(o.eventDate)}</p>`
          +(cancelled?`<p class="track-cancelled"><strong>This order was cancelled${when.Cancelled?' on '+fmtDate(when.Cancelled):''}.</strong> Contact the store if you did not ask for this.</p>`
          :`<ol class="track-steps">${steps.map((s,i)=>`<li class="${i<idx?'done':i===idx?'current':''}"${i===idx?' aria-current="step"':''}><span class="track-dot" aria-hidden="true">${i<idx?'✓':''}</span><div><strong>${s[0]}</strong>${when[s[0]]?`<small>${fmtDate(when[s[0]])}</small>`:''}${i===idx?`<p>${s[1]}</p>`:''}</div></li>`).join('')}</ol>`)
          +`<h4>Items</h4>${o.items.map(i=>`<p>${esc(i.name)} · Size ${esc(i.size)} × ${esc(i.quantity)}</p>`).join('')}${moneyBlock(o)}`;
        result.hidden=false;msg.textContent='';
      }catch(err){msg.textContent=err.message==='Failed to fetch'?'Could not reach the store server. Start it with npm start and try again.':err.message;}
    }
    form.addEventListener('submit',e=>{e.preventDefault();lookup();});
    if(wanted&&email.value)lookup();
  }
  document.addEventListener('DOMContentLoaded',()=>{
    setupHeaderSearch();
    document.addEventListener('aisociety:ready',setupHeaderSearch);
    setupSearch(); setupAvailability(); setupTracking();
    // app.js renders the catalog after its async API request; keep wishlist hearts in sync.
    const target=$('#allProducts')||$('#featuredProducts');if(target){new MutationObserver(addWishlistButtons).observe(target,{childList:true});}
    const headerReady=$('#siteHeader');if(headerReady){const readyObserver=new MutationObserver(()=>{setupHeaderSearch();addWishlistButtons();renderWishlist();});readyObserver.observe(headerReady,{childList:true,subtree:true});}
    setTimeout(()=>{addWishlistButtons();renderWishlist();},700);
    // Add the size chart to the product window each time app.js opens it.
    if(typeof window.openProductDetails==='function'){const open=window.openProductDetails;window.openProductDetails=function(id){open(id);addSizeChart(id);};}
  });
  window.renderWishlist=renderWishlist;
})();
