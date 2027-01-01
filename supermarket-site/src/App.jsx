import {Fragment,useCallback,useEffect,useRef,useState} from 'react'
import {createClient} from '@supabase/supabase-js'
import logo from './assets/logo.webp'
const sb=createClient(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_ANON_KEY)
const WA=import.meta.env.VITE_WHATSAPP_NUMBER||'817086901215'
const BRAND='Sena Kade'
// Fill these in to show them on the Contact page (empty ones are hidden)
const CONTACT={address:'Shizuoka, Japan',email:'',hours:'',instagram:'',facebook:''}
const yen=n=>new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',minimumFractionDigits:2,maximumFractionDigits:2}).format(n)
const unit=p=>Math.max(0,Math.round(p.price-(p.discount||0)))
const TAX_RATE=8
const calc=it=>{const sub=it.reduce((sum,i)=>sum+unit(i)*i.qty,0);const tax=sub*TAX_RATE/100;return{sub,tax,total:(sub*100+sub*TAX_RATE)/100}}
const orderNo=o=>'SO-'+new Date(o.created_at).getFullYear()+'-'+String(o.id).padStart(4,'0')
const catKind=n=>{const s=String(n||'').trim().toLowerCase();return /^offers?$/.test(s)?'offers':/^vegetables?$/.test(s)?'veg':''}
const catRank=c=>({offers:0,veg:1}[catKind(c.name)]??2)
const catIcon=n=>{const k=catKind(n);if(k==='offers')return '🔥';if(k==='veg')return '🥬';const s=String(n).toLowerCase()
 return /rice|flour|grain|dhal|lentil/.test(s)?'🌾':/spice|curry|masala/.test(s)?'🌶️':/fish|meat|chicken|seafood/.test(s)?'🐟':/drink|tea|coffee|beverage/.test(s)?'🍵':/snack|biscuit|sweet/.test(s)?'🍪':/fruit/.test(s)?'🍌':/oil|sauce/.test(s)?'🫙':'🛒'}
const isToday=d=>{const a=new Date(d),b=new Date();return a.toDateString()===b.toDateString()}
const lazyXLSX=()=>import('xlsx')
// Optimize locally; keep original references until a replacement is saved.
async function optimizePhoto(file,max=800,target=120000){
 if(!file.type.startsWith('image/')||file.size>25000000)throw new Error('Choose an image under 25 MB')
 const u=URL.createObjectURL(file),img=new Image()
 try{await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error('Invalid image'));img.src=u})
 const k=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*k));c.height=Math.max(1,Math.round(img.naturalHeight*k));c.getContext('2d').drawImage(img,0,0,c.width,c.height)
 let blob;for(const q of [.82,.76,.70,.64,.58,.52,.46,.40,.34]){blob=await new Promise(r=>c.toBlob(r,'image/webp',q));if(!blob||blob.type!=='image/webp')throw new Error('WebP encoding unavailable');if(blob.size<=target)break}
 if(file.type==='image/webp'&&k===1&&file.size<=blob.size)return file;return blob
 }finally{URL.revokeObjectURL(u)}
}
async function uploadOptimized(file,max,target){const blob=await optimizePhoto(file,max,target),path='optimized-'+crypto.randomUUID()+'.webp';const r=await sb.storage.from('products').upload(path,blob,{contentType:'image/webp',cacheControl:'31536000',upsert:false});if(r.error)throw r.error;return {url:sb.storage.from('products').getPublicUrl(path).data.publicUrl,before:file.size,after:blob.size}}
const imageLedgerKey='sena-image-ledger-v43:'+import.meta.env.VITE_SUPABASE_URL;
function readImageLedger(){try{return JSON.parse(localStorage.getItem(imageLedgerKey)||'[]')}catch{return []}}
function imagePath(value){try{const u=new URL(value),base=new URL(import.meta.env.VITE_SUPABASE_URL),prefix='/storage/v1/object/public/products/';if(u.origin!==base.origin||!u.pathname.startsWith(prefix))return null;return decodeURIComponent(u.pathname.slice(prefix.length))}catch{return null}}
async function allImageReferences(){const refs=new Set();for(const table of ['products','categories','orders','site_settings']){for(let start=0;;start+=500){const r=await sb.from(table).select('*').order(table==='site_settings'?'key':'id').range(start,start+499);if(r.error)throw r.error;const walk=v=>{if(typeof v==='string'){const path=imagePath(v);if(path)refs.add(path)}else if(v&&typeof v==='object')Object.values(v).forEach(walk)};r.data.forEach(walk);if(r.data.length<500)break}}return refs}
async function listStorageImages(){
 const bucket=sb.storage.from('products'), files=[];
 async function walk(prefix){for(let offset=0;;offset+=100){const r=await bucket.list(prefix,{limit:100,offset,sortBy:{column:'name',order:'asc'}});if(r.error)throw r.error;for(const x of r.data){const path=prefix?prefix+'/'+x.name:x.name;if(!x.id&&!x.metadata){await walk(path);continue}if(/\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(path))files.push({path,size:Number(x.metadata?.size)||0,url:bucket.getPublicUrl(path).data.publicUrl});}if(r.data.length<100)break;}}
 await walk('');return files;
}
function StorageCleanup({disabled,onBusy}){
 const [rows,setRows]=useState([]),[selected,setSelected]=useState([]),[working,setWorking]=useState(false),[note,setNote]=useState(''),[reviewed,setReviewed]=useState(false);
 async function scan(){setWorking(true);onBusy(true);setRows([]);setSelected([]);setReviewed(false);try{const refs=await allImageReferences(),files=await listStorageImages();const candidates=files.filter(x=>!refs.has(x.path));setRows(candidates);setNote(`${files.length} image files scanned; ${candidates.length} unreferenced candidates. These are not proven duplicates.`)}catch(e){setNote('Scan failed: '+e.message)}finally{setWorking(false);onBusy(false)}}
 async function remove(){if(!reviewed||!selected.length||!confirm('Permanently delete '+selected.length+' reviewed files? This cannot be undone.'))return;setWorking(true);onBusy(true);let count=0,freed=0;try{for(const path of selected){const refs=await allImageReferences();if(refs.has(path))throw new Error('File is now referenced: '+path);const r=await sb.storage.from('products').remove([path]);if(r.error)throw r.error;count++;freed+=rows.find(x=>x.path===path)?.size||0;setRows(a=>a.filter(x=>x.path!==path));setSelected(a=>a.filter(x=>x!==path));}setNote(`Deleted ${count} files; ${Math.round(freed/1024)} KiB of listed storage removed.`)}catch(e){setNote(`Stopped after ${count} deletions: ${e.message}. Rescan before retrying.`)}finally{setWorking(false);onBusy(false);setReviewed(false)}}
 return <div className="kv"><h3>Storage scanner · all versions</h3><p>Finds unreferenced images in the products bucket, including older versions. No image downloads during scanning. Candidates may include unrelated uploads; preview and back up before deleting. External links, unsaved edits and records hidden by database policies cannot be verified. Stop other admin edits first.</p><button disabled={disabled||working} onClick={scan}>Scan storage for unused images</button><p>{note}</p><p>Candidate size: {(rows.reduce((a,x)=>a+x.size,0)/1024/1024).toFixed(2)} MiB · Selected: {selected.length}</p><div className="row"><button disabled={disabled||working||!rows.length} onClick={()=>{setSelected(rows.map(x=>x.path));setReviewed(false)}}>Select all candidates</button><button disabled={disabled||working} onClick={()=>{setSelected([]);setReviewed(false)}}>Clear selection</button></div><div style={{maxHeight:360,overflow:'auto'}}><table><thead><tr><th>Select</th><th>Storage path</th><th>Size</th><th>Preview</th></tr></thead><tbody>{rows.map(x=><tr key={x.path}><td><input type="checkbox" disabled={disabled||working} checked={selected.includes(x.path)} onChange={e=>{setSelected(a=>e.target.checked?[...a,x.path]:a.filter(p=>p!==x.path));setReviewed(false)}}/></td><td>{x.path}</td><td>{Math.round(x.size/1024)} KiB</td><td><a href={x.url} target="_blank" rel="noreferrer">Preview original</a></td></tr>)}</tbody></table></div><label><input type="checkbox" checked={reviewed} disabled={disabled||working||!selected.length} onChange={e=>setReviewed(e.target.checked)}/> I reviewed and backed up selected files, verified no external references, and stopped other admin edits.</label><button className="del" disabled={disabled||working||!reviewed||!selected.length} onClick={remove}>Delete selected ({selected.length})</button></div>
}
function ImageOptimization({cats,load}){
 const [allProducts,setAllProducts]=useState([]),[productsLoading,setProductsLoading]=useState(true),[productsLoadError,setProductsLoadError]=useState('');
 async function refreshProducts(){setProductsLoading(true);setProductsLoadError('');try{const all=[];for(let start=0;;start+=500){const r=await sb.from('products').select('id,name,image_url').order('id',{ascending:true}).range(start,start+499);if(r.error)throw r.error;all.push(...(r.data||[]));if(!r.data||r.data.length<500)break;}setAllProducts(all);}catch(e){setProductsLoadError(e.message||'Could not load product images');setAllProducts([]);}finally{setProductsLoading(false)}}
 useEffect(()=>{refreshProducts()},[]);
 const [ledger,setLedger]=useState(readImageLedger),[candidates,setCandidates]=useState([]),[cleanupBusy,setCleanupBusy]=useState(false),[cleanupNote,setCleanupNote]=useState('');
 function saveLedger(next){localStorage.setItem(imageLedgerKey,JSON.stringify(next));setLedger(next)}
 async function scanOriginals(){setCleanupBusy(true);setCandidates([]);try{const refs=await allImageReferences();const list=readImageLedger().filter(x=>!x.deleted&&x.originalPath&&!refs.has(x.originalPath)&&refs.has(x.replacementPath));setCandidates([...new Map(list.map(x=>[x.originalPath,x])).values()]);setCleanupNote(list.length+' recorded unused originals found. Review before deletion.')}catch(e){setCleanupNote('Scan failed: '+e.message)}finally{setCleanupBusy(false)}}
 async function deleteOriginal(x){if(!confirm('Permanently delete original '+x.originalPath+'? Ensure no other admin is editing images and no external references exist.'))return;setCleanupBusy(true);try{const refs=await allImageReferences();if(refs.has(x.originalPath)||!refs.has(x.replacementPath))throw new Error('References changed; rescan required');const check=await fetch(x.replacementUrl,{method:'HEAD',cache:'no-store'});if(!check.ok)throw new Error('Replacement unavailable');const r=await sb.storage.from('products').remove([x.originalPath]);if(r.error)throw r.error;saveLedger(readImageLedger().map(y=>y.originalPath===x.originalPath?{...y,deleted:true}:y));setCandidates(a=>a.filter(y=>y.originalPath!==x.originalPath));setCleanupNote('Original deleted: '+x.originalPath)}catch(e){setCleanupNote('Cleanup failed: '+e.message)}finally{setCleanupBusy(false)}}
 const bytes=n=>(n/1024).toFixed(1)+' KiB';
 const originalTotal=ledger.reduce((a,x)=>a+x.before,0),optimizedTotal=ledger.reduce((a,x)=>a+x.after,0);

 const [selected,setSelected]=useState([]),[busy,setBusy]=useState(false),[paused,setPaused]=useState(false),[stopping,setStopping]=useState(false),[results,setResults]=useState({}),[progress,setProgress]=useState({total:0,done:0}),[current,setCurrent]=useState('');
 const control=useRef({running:false,pause:false,stop:false});
 useEffect(()=>()=>{control.current.stop=true;control.current.pause=false},[]);
 const rows=[...allProducts.map(x=>({...x,table:'products'})),...cats.map(x=>({...x,table:'categories'}))].filter(x=>x.image_url).map(x=>({...x,key:x.table+':'+x.id,done:x.table==='categories'&&x.image_url.includes('/category-optimized-')}));
 const pending=rows.filter(x=>!x.done&&results[x.key]?.status!=='success');
 const categoryPending=pending.filter(x=>x.table==='categories');
 const productPending=pending.filter(x=>x.table==='products');
 const failed=pending.filter(x=>results[x.key]?.status==='failed');
 const eligible=pending.filter(x=>results[x.key]?.status!=='skipped');
 async function processImage(x){const base=new URL(import.meta.env.VITE_SUPABASE_URL),url=new URL(x.image_url);if(url.origin!==base.origin||!url.pathname.includes('/storage/v1/object/public/products/'))throw new Error('Not an existing public product-bucket image');const r=await fetch(url);if(!r.ok)throw new Error('Download failed');const file=await r.blob();const max=x.table==='products'?400:300,target=x.table==='products'?45000:30000;const bitmap=await createImageBitmap(file);const needsResize=Math.max(bitmap.width,bitmap.height)>max;bitmap.close();const blob=await optimizePhoto(file,max,target);if(blob.size>=file.size&&!needsResize)return {key:x.key,name:x.name,message:'Skipped: already within thumbnail size and no file-size saving',status:'skipped'};const path=(x.table==='categories'?'category-optimized-':'optimized-')+crypto.randomUUID()+'.webp';const uploaded=await sb.storage.from('products').upload(path,blob,{contentType:'image/webp',cacheControl:'31536000',upsert:false});if(uploaded.error)throw uploaded.error;const v={url:sb.storage.from('products').getPublicUrl(path).data.publicUrl,before:file.size,after:blob.size};const check=await fetch(v.url,{method:'HEAD'});if(!check.ok)throw new Error('Replacement verification failed');const update=await sb.from(x.table).update({image_url:v.url}).eq('id',x.id).eq('image_url',x.image_url).select('id');if(update.error||!update.data?.length)throw new Error(update.error?.message||'Image changed; retry after refresh');try{saveLedger([...readImageLedger(),{key:x.key,name:x.name,originalPath:imagePath(x.image_url),replacementPath:path,replacementUrl:v.url,before:v.before,after:v.after,deleted:false}])}catch(e){console.warn('Optimization history could not be saved',e)}return {key:x.key,name:x.name,message:'Saved '+Math.round((v.before-v.after)/1024)+' KB',saved:v.before-v.after,status:'success'}}
 async function run(items){
  if(control.current.running||cleanupBusy||!items.length)return;
  if(!confirm('Optimize '+items.length+' images? Originals will be retained. Keep this tab open.'))return;
  control.current={running:true,pause:false,stop:false};setBusy(true);setPaused(false);setStopping(false);setProgress({total:items.length,done:0});
  try{for(let offset=0;offset<items.length;offset+=5){
   for(const x of items.slice(offset,offset+5)){
    while(control.current.pause&&!control.current.stop)await new Promise(r=>setTimeout(r,200));
    if(control.current.stop)break;
    setCurrent(x.name);let result;
    try{result=await processImage(x)}catch(e){result={key:x.key,name:x.name,status:'failed',message:'Failed: '+e.message}}
    setResults(a=>({...a,[x.key]:result}));setProgress(a=>({...a,done:a.done+1}));
    if(result.status!=='failed')setSelected(a=>a.filter(k=>k!==x.key));
   }
   if(control.current.stop)break;
   await new Promise(r=>setTimeout(r,250));
  }}finally{try{await load();await refreshProducts()}finally{control.current.running=false;setBusy(false);setPaused(false);setStopping(false);setCurrent('')}}
 }
 const percent=progress.total?Math.round(progress.done/progress.total*1000)/10:0;
 const summary=Object.values(results);
 return <section className="kv"><h2>Image Optimization · Product thumbnails 400px / target 35–45KB · Category images 300px / target 30KB</h2><div className="kv"><h3>Recorded optimization savings</h3><p>Original: {bytes(originalTotal)} · Optimized: {bytes(optimizedTotal)} · Transfer saved: {bytes(originalTotal-optimizedTotal)} · Compression: {originalTotal?((originalTotal-optimizedTotal)/originalTotal*100).toFixed(1):0}%</p><p>Confirmed original files deleted: {bytes(ledger.filter(x=>x.deleted).reduce((a,x)=>a+x.before,0))}. History is local to this browser, from V43 onward; not actual Supabase billing usage.</p><StorageCleanup disabled={busy||cleanupBusy} onBusy={setCleanupBusy}/><h3>Recorded original image cleanup</h3><p>Only originals recorded by V43 are eligible. Checks products, categories and orders; external references cannot be verified. Back up originals and stop other admin edits before deletion.</p><button disabled={busy||cleanupBusy} onClick={scanOriginals}>Scan recorded unused originals</button><p>{cleanupNote}</p>{candidates.map(x=><div key={x.originalPath} className="row"><span>{x.name} · {bytes(x.before)}</span><a href={x.replacementUrl} target="_blank" rel="noreferrer">Preview replacement</a><button disabled={busy||cleanupBusy} onClick={()=>deleteOriginal(x)}>Delete original</button></div>)}</div><p>{productsLoading?'Loading all product images…':productsLoadError?'Product image load failed: '+productsLoadError:'Products loaded: '+allProducts.length} · Images: {rows.length} · Optimized: {rows.length-pending.length} · Pending: {pending.length}</p><p>Estimated transfer saving per complete image download: {Math.round(summary.reduce((a,x)=>a+(x.saved||0),0)/1024)} KB (this session). Originals are retained until explicitly deleted.</p>
 <div className="row" style={{flexWrap:'wrap',gap:8}}>
 <button disabled={busy||cleanupBusy||!pending.length} onClick={()=>setSelected(pending.map(x=>x.key))}>Select All</button>
 <button disabled={busy||cleanupBusy||!productPending.length} onClick={()=>setSelected(productPending.map(x=>x.key))}>Select Product Images ({productPending.length})</button>
 <button disabled={busy||cleanupBusy||!productPending.length} onClick={()=>run(productPending)}>Optimize Product Images ({productPending.length})</button>
 <button disabled={busy||cleanupBusy||!categoryPending.length} onClick={()=>setSelected(categoryPending.map(x=>x.key))}>Select Category Images ({categoryPending.length})</button>
 <button disabled={busy||cleanupBusy||!categoryPending.length} onClick={()=>run(categoryPending)}>Optimize Category Images ({categoryPending.length})</button>
 <button disabled={busy||cleanupBusy||!eligible.length} onClick={()=>setSelected(eligible.map(x=>x.key))}>Select Unoptimized</button>
 <button disabled={busy||cleanupBusy||!eligible.length} onClick={()=>setSelected(eligible.slice(0,5).map(x=>x.key))}>Select Next 5</button>
 <button disabled={busy} onClick={()=>setSelected([])}>Clear Selection</button>
 <button disabled={busy||cleanupBusy||!pending.some(x=>selected.includes(x.key))} onClick={()=>run(pending.filter(x=>selected.includes(x.key)))}>Optimize Selected ({pending.filter(x=>selected.includes(x.key)).length})</button>
 <button disabled={busy||cleanupBusy||!eligible.length} onClick={()=>run(eligible)}>Optimize All ({eligible.length})</button>
 <button disabled={busy||cleanupBusy||!failed.length} onClick={()=>run(failed)}>Retry Failed ({failed.length})</button>
 <button disabled={!busy||stopping} onClick={()=>{control.current.pause=!paused;setPaused(!paused)}}>{paused?'Resume':'Pause'}</button>
 <button disabled={!busy||stopping} onClick={()=>{control.current.stop=true;control.current.pause=false;setPaused(false);setStopping(true)}}>Stop</button></div>
 <p>{stopping?'Stopping after current image…':paused?'Pause requested (after current image)':busy?'Optimizing: '+current:'Ready'} · {progress.done} / {progress.total} ({percent}%)</p><progress style={{width:'100%'}} max={progress.total||1} value={progress.done}/>
 <p>Saved: {summary.filter(x=>x.status==='success').length} · Failed: {failed.length} · Skipped: {summary.filter(x=>x.status==='skipped').length}</p><p>Images are processed sequentially in groups of five. Keep this page open; progress is session-only.</p>
 <div style={{maxHeight:440,overflow:'auto'}}><table><thead><tr><th>Select</th><th>Image</th><th>Status</th></tr></thead><tbody>{rows.map(x=><tr key={x.key}><td><input type="checkbox" disabled={busy||x.done||results[x.key]?.status==='success'} checked={selected.includes(x.key)} onChange={e=>setSelected(a=>e.target.checked?[...a,x.key]:a.filter(k=>k!==x.key))}/></td><td>{x.name}</td><td>{results[x.key]?.message||(x.done?'Optimized':'Pending')}</td></tr>)}</tbody></table></div></section>
}

function buildWaMessage(o,no){
 const lines=o.items.map((i,n)=>`${n+1}. ${i.name}  x${i.qty}  @ ${yen(i.price)} = ${yen(i.price*i.qty)}`).join('\n')
 return `NEW ORDER ${no} - ${BRAND}\n\n`+
  `Items:\n${lines}\n\n`+
  `Subtotal: ${yen(o.subtotal)}\nTax: ${yen(o.tax)}\nPayment method: ${paymentLabel(o.payment_method)}\nCOD fee: ${yen(o.cod_fee||0)}\nTotal: ${yen(o.total)}\n\n`+
  `Customer: ${o.customer_name}\nMobile: ${o.phone}\n`+
  `Postal code: ${o.postal_code||'-'}\nDelivery address: ${o.address||'-'}\n`+
  `Delivery date: ${o.delivery_date||'-'}\nDelivery time: ${o.delivery_time||'-'}`+
  (o.order_note?`\n\nNote: ${o.order_note}`:'')
}

const paymentLabel=m=>m==='COD'?'Cash on Delivery (COD)':m==='BANK_TRANSFER'?'Bank Transfer':'Not recorded'
const earliestDeliveryDate=(now=new Date())=>{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);const get=k=>Number(parts.find(p=>p.type===k).value);return new Date(Date.UTC(get('year'),get('month')-1,get('day')+2)).toISOString().slice(0,10)}
const blankForm={payment_method:'',name:'',phone:'',address:'',delivery_date:'',delivery_time:'',postal1:'',postal2:'',note:''}
const parseBlockedDeliveryDates=value=>{try{const parsed=typeof value==='string'?JSON.parse(value||'[]'):value;return Array.isArray(parsed)?parsed.map(x=>typeof x==='string'?x:(x?.date||x?.delivery_date||'')).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)):[]}catch{return []}}
const TIME_SLOTS=['9-12','12-14','14-16','16-18','18-20','19-21']
const PAGE=24
const CACHE_PREFIX='sena_catalog_cache_v2:'+import.meta.env.VITE_SUPABASE_URL+':'
const CACHE_TTL={categories:60*60*1000,newArrivals:15*60*1000,products:15*60*1000,search:5*60*1000}
function cacheRead(key){
 try{const raw=localStorage.getItem(CACHE_PREFIX+key);if(!raw)return null;const entry=JSON.parse(raw);if(!entry||Date.now()>entry.expiresAt){localStorage.removeItem(CACHE_PREFIX+key);return null}return entry.data}catch{return null}
}
function cacheWrite(key,data,ttl){
 try{localStorage.setItem(CACHE_PREFIX+key,JSON.stringify({data,expiresAt:Date.now()+ttl}))}catch(e){
  // Storage can be full or disabled. Remove expired catalog entries and continue without caching.
  try{for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k?.startsWith(CACHE_PREFIX)){const x=JSON.parse(localStorage.getItem(k)||'null');if(!x||Date.now()>x.expiresAt)localStorage.removeItem(k)}}localStorage.setItem(CACHE_PREFIX+key,JSON.stringify({data,expiresAt:Date.now()+ttl}))}catch{}
 }
}
function invalidateCatalogCache(){try{for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k?.startsWith(CACHE_PREFIX))localStorage.removeItem(k)}}catch{}}
function useCatalog(enabled){
 const [data,setData]=useState(()=>cacheRead('catalog'))
 const [st,setSt]=useState({loading:true,error:''})
 const load=useCallback(async(force=false)=>{
  if(!force){const cached=cacheRead('catalog');if(cached){setData(cached);setSt({loading:false,error:''});return}}
  setSt(s=>({...s,loading:true,error:''}))
  try{
   const [cachedCats,cachedNew]=[cacheRead('categories'),cacheRead('new-arrivals')]
   const [c,p]=await Promise.all([
    cachedCats?Promise.resolve({data:cachedCats,error:null}):sb.from('categories').select('id,name,parent_id,active,image_url').order('name'),
    cachedNew?Promise.resolve({data:cachedNew,error:null}):sb.from('products').select('id,name,price,discount,image_url,category_id,stock,available,new_arrival').eq('new_arrival',true).order('name').limit(4)
   ])
   if(c.error||p.error)throw new Error((c.error||p.error).message)
   if(!cachedCats)cacheWrite('categories',c.data||[],CACHE_TTL.categories)
   if(!cachedNew)cacheWrite('new-arrivals',p.data||[],CACHE_TTL.newArrivals)
   const d={cats:c.data||[],prods:p.data||[]}
   setData(d);cacheWrite('catalog',d,CACHE_TTL.products)
   setSt({loading:false,error:''})
  }catch(e){setSt({loading:false,error:e.message||'Network problem'})}
 },[])
 useEffect(()=>{if(enabled)load()},[enabled,load])
 const allCats=data?.cats||[]
 const cats=allCats.filter(c=>c.active!==false&&(c.parent_id==null||allCats.some(a=>a.id===c.parent_id&&a.active!==false)))
 return {cats,prods:data?.prods||[],ready:!!data,loading:st.loading,error:st.error,reload:()=>load(true)}
}

/* ---------- routing ---------- */
function parseRoute(h){
 const p=h.replace(/^#\/?/,'').split('/')
 if(p[0]==='store')return {page:'store',cat:p[1]||null}
 if(p[0]==='contact')return {page:'contact'}
 return {page:'home'}
}

/* ---------- shared bits ---------- */
function Header({page,count,openCart}){
 return <header className="site-header"><div className="wrap">
  <a className="brand" href="#/"><img src={logo} alt="" width="46" height="46"/><span><b>{BRAND}</b><small>සෙනා කඩේ · Shizuoka</small></span></a>
  <nav className="nav" aria-label="Main">
   <a href="#/" className={page==='home'?'on':''}>Home</a>
   <a href="#/store" className={page==='store'?'on':''}>Store</a>
   <a href="#/contact" className={page==='contact'?'on':''}>Contact us</a>
  </nav>
  <button className="cart-btn" onClick={openCart} aria-label={`Open basket, ${count} items`}>
   <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/></svg>
   <span className="t">Basket</span><span className="n">{count}</span></button>
 </div></header>}

function Guarantee(){return <div className="guarantee">ඔබ මිලදී ගන්නා භාණ්ඩ නිසි ගුණාත්මකභාවයෙන් නොතිබුණහොත් නැවත ඔබට මුදල් ගෙවනු ලැබේ.</div>}

function Footer(){
 return <footer className="site-footer"><div className="wrap">
  <div><b>{BRAND}</b><small>セナカデー</small><small>Sri Lankan groceries, Shizuoka, Japan</small></div>
  <div><a href="#/">Home</a><a href="#/store">Store</a><a href="#/contact">Contact us</a></div>
  <div><a href={`https://wa.me/${WA}`} target="_blank" rel="noopener">WhatsApp us</a><small>© {new Date().getFullYear()} {BRAND}</small></div>
 </div></footer>}

function Skeletons({n=8}){return <div className="grid">{Array.from({length:n},(_,i)=><div key={i} className="skel card-s"/>)}</div>}

function Problem({error,retry}){
 return <div className="state"><h3>We couldn't load the items</h3>
  <p>{/fetch|network|failed/i.test(error)?'Please check your internet connection and try again.':error}</p>
  <div className="actions"><button onClick={retry}>Try again</button><a className="btn light" style={{padding:'10px 20px'}} href={`https://wa.me/${WA}`} target="_blank" rel="noopener">Order on WhatsApp</a></div></div>}

/* ---------- product card ---------- */
function ProductCard({p,add,chg,qtyInCart}){
 const [ok,setOk]=useState(false),[bad,setBad]=useState(false)
 const out=!p.available||p.stock<1
 return <div className="card">
  {p.discount>0&&<span className="badge">-{yen(p.discount)}</span>}
  {p.new_arrival&&<span className="badge new">NEW</span>}
  {p.image_url&&!bad?<div className="im"><img className={ok?'ok':''} src={p.image_url} alt={p.name} loading="lazy" decoding="async" width="300" height="300" onLoad={()=>setOk(true)} onError={()=>setBad(true)}/></div>:<div className="im ph" aria-hidden="true">🍃</div>}
  <div className="nm">{p.name}</div>
  <div>{p.discount>0&&<span className="old">{yen(p.price)} </span>}<span className="price">{yen(unit(p))}</span></div>
  <small>Tax {TAX_RATE}% extra{qtyInCart>0?` • ${qtyInCart} in basket`:''}</small>
  {qtyInCart>0?<div className="stepper card-stepper">
    <button className="alt" aria-label={`Remove one ${p.name} from basket`} onClick={()=>chg(p.id,-1)}>−</button>
    <b aria-live="polite">{qtyInCart}</b>
    <button className="alt" aria-label={`Add one ${p.name} to basket`} onClick={()=>add(p,1)} disabled={out||qtyInCart>=p.stock}>+</button>
   </div>:<button className="add" disabled={out} onClick={()=>add(p,1)}>{out?'Sold out':'Add to basket'}</button>}
 </div>}

/* ---------- category carousel ---------- */
function CatCarousel({items}){
 return <div className="catgrid">{items.map(c=><a key={c.key} className={'cc '+(c.kind||'')} href={c.href}>
  {c.image_url?<img src={c.image_url} alt="" loading="lazy" decoding="async"/>:<span className="cc-ic" aria-hidden="true">{c.icon}</span>}
  <div className="cc-l"><b>{c.name}</b>{c.count!=null&&<small>{c.count} items</small>}</div></a>)}</div>}

const stockRank=p=>!p.available||p.stock<1?1:0
const inStockFirst=items=>[...items].sort((a,b)=>stockRank(a)-stockRank(b))

/* ---------- Home ---------- */
function Home({cat}){
 const {cats,prods,ready,loading,error,reload}=cat
 const sorted=cats.filter(c=>c.parent_id==null).sort((a,b)=>catRank(a)-catRank(b)||a.name.localeCompare(b.name))
 const news=inStockFirst(prods.filter(p=>p.new_arrival)).slice(0,4)
 return <>
  <section className="hero"><div className="wrap">
   <div>
    <span className="eyebrow">🍃 Sri Lankan groceries · Shizuoka, Japan</span>
    <h1>Fresh taste of home, <em>delivered</em> to your door.</h1>
    <p>Rice, spices, vegetables and everyday essentials from Sri Lanka. Choose your items, pick a delivery time and confirm on WhatsApp — simple.</p>
    <div className="cta"><a className="btn" href="#/store">Shop now →</a><a className="btn light" href="#/contact">Contact us</a></div>
   </div>
   <div className="art"><img src={logo} alt={`${BRAND} logo`} width="360" height="360" fetchpriority="high"/></div>
  </div></section>
  <Guarantee/>

  <section className="sec"><div className="wrap">
   <div className="sec-head"><div><h2>Shop by category</h2><p>Find what you need in a tap.</p></div><a href="#/store">View all items →</a></div>
   {error&&!ready?<Problem error={error} retry={reload}/>:
    !ready&&loading?<div className="cat-tiles">{Array.from({length:6},(_,i)=><div key={i} className="skel" style={{height:112}}/>)}</div>:
    <CatCarousel items={[{key:'all',name:'All items',href:'#/store',icon:'🛍️'},...sorted.map(c=>({key:c.id,name:c.name,href:'#/store/'+c.id,image_url:c.image_url,kind:catKind(c.name),icon:catIcon(c.name)}))]}/>}
  </div></section>

  {news.length>0&&<section className="sec alt"><div className="wrap">
   <div className="sec-head"><div><h2>New arrivals</h2><p>Just landed on our shelves.</p></div><a href="#/store/new">See all →</a></div>
   <div className="grid">{news.map(p=><a key={p.id} href="#/store/new" style={{textDecoration:'none',color:'inherit'}} className="card">
    {p.new_arrival&&<span className="badge new">NEW</span>}
    {p.image_url?<div className="im"><img className="ok" src={p.image_url} alt={p.name} loading="lazy" decoding="async" width="300" height="300"/></div>:<div className="im ph">🍃</div>}
    <div className="nm">{p.name}</div><span className="price">{yen(unit(p))}</span></a>)}</div>
  </div></section>}

  <section className="sec"><div className="wrap">
   <div className="sec-head"><div><h2>Why Sena Kade?</h2></div></div>
   <div className="feat">
    <div><span className="ic">🌿</span><h3>Fresh & authentic</h3><p>Real Sri Lankan products, picked with care for quality.</p></div>
    <div><span className="ic">🚚</span><h3>Home delivery</h3><p>Choose your own date and time slot — we bring it to you.</p></div>
    <div><span className="ic">💬</span><h3>Order on WhatsApp</h3><p>Confirm your basket in a message. No account, no hassle.</p></div>
    <div><span className="ic">✅</span><h3>Quality guarantee</h3><p>Not happy with the quality? You get your money back.</p></div>
   </div>
  </div></section>

  <section className="sec alt"><div className="wrap">
   <div className="sec-head"><div><h2>How to order</h2></div></div>
   <div className="steps">
    <div><h3>Pick your items</h3><p>Browse the store and add what you need to the basket.</p></div>
    <div><h3>Enter delivery details</h3><p>Address, postal code, date and time slot.</p></div>
    <div><h3>Confirm on WhatsApp</h3><p>Your order is sent to us on WhatsApp instantly.</p></div>
    <div><h3>Receive at home</h3><p>We deliver in your chosen time slot.</p></div>
   </div>
  </div></section>

  <section className="sec"><div className="wrap"><div className="cta-band">
   <div><h2>Ready to fill your basket?</h2><p>Open the store and start shopping.</p></div>
   <a className="btn light" href="#/store">Go to store →</a></div></div></section>
 </>}

/* ---------- Store ---------- */
function Store({cat,cart,add,chg,route}){
 const {cats,ready,loading,error,reload}=cat
 const [q,setQ]=useState(''),[items,setItems]=useState([]),[page,setPage]=useState(0),[more,setMore]=useState(false),[fetching,setFetching]=useState(false),[fetchError,setFetchError]=useState(''),[showAll,setShowAll]=useState(false)
 const sel=route.cat==='new'?'new':route.cat?Number(route.cat):null
 const sorted=cats.filter(c=>c.parent_id==null).sort((a,b)=>catRank(a)-catRank(b)||a.name.localeCompare(b.name))
 const ql=q.trim()
 const cur=typeof sel==='number'?cats.find(c=>c.id===sel):null,k=cur&&catKind(cur.name)
 const parent=cur?.parent_id??cur?.id
 const children=cats.filter(c=>c.parent_id===parent&&parent!=null)
 const chooseChild=cur&&cur.parent_id==null&&children.length>0&&!showAll&&!ql
 const inCart=id=>(cart.find(i=>i.id===id)||{}).qty||0
 const fetchPage=useCallback(async(nextPage,replace=true)=>{
  if(!ready)return
  const filterKey=sel==='new'?'new':(sel==null?'all':String(sel))
  const cacheKey=(ql?'search:':'products:')+filterKey+':'+(ql.toLowerCase()||'')+':'+nextPage
  const cached=cacheRead(cacheKey)
  if(cached){setItems(old=>replace?cached.rows:[...old,...cached.rows]);setPage(nextPage);setMore(cached.more);setFetchError('');return}
  setFetching(true);setFetchError('')
  try{
   let query=sb.from('products').select('id,name,price,discount,image_url,category_id,stock,available,new_arrival').order('available',{ascending:false}).order('stock',{ascending:false}).order('name').range(nextPage*PAGE,nextPage*PAGE+PAGE-1)
   if(sel==='new')query=query.eq('new_arrival',true)
   else if(typeof sel==='number'){
    if(cur?.parent_id!=null)query=query.eq('category_id',sel)
    else {const ids=[sel,...children.map(c=>c.id)];query=query.in('category_id',ids)}
   }
   if(ql)query=query.ilike('name','%'+ql.replace(/[,%]/g,'')+'%')
   const r=await query;if(r.error)throw r.error
   const rows=r.data||[],hasMore=rows.length===PAGE
   cacheWrite(cacheKey,{rows,more:hasMore},ql?CACHE_TTL.search:CACHE_TTL.products)
   setItems(old=>replace?rows:[...old,...rows]);setPage(nextPage);setMore(hasMore)
  }catch(e){setFetchError(e.message||'Could not load products')}
  finally{setFetching(false)}
 },[ready,sel,cur?.parent_id,children.map(c=>c.id).join(','),ql])
 useEffect(()=>{setItems([]);setPage(0);setMore(false);if(ready&&!chooseChild)fetchPage(0,true)},[ready,sel,ql,chooseChild,fetchPage])
 useEffect(()=>{setShowAll(false);setQ('')},[sel])
 const go=v=>{setShowAll(false);location.hash=v==null?'#/store':'#/store/'+v;setQ('');window.scrollTo(0,0)}
 const title=sel==='new'?'New arrivals':cur?cur.name:'All items'
 return <div className="wrap">
  <div className="page-head"><h1>Store</h1><p>Choose a category or search for an item.</p></div>
  <div className="store">
   <aside className="side" aria-label="Categories">
    <button className={!sel?'on':''} onClick={()=>go(null)}>All items</button>
    <button className={sel==='new'?'on':''} onClick={()=>go('new')}>New arrivals</button>
    {sorted.map(c=>{const kk=catKind(c.name);return <button key={c.id} className={((sel===c.id||cur?.parent_id===c.id)?'on ':'')+(kk?'hot '+kk:'')} onClick={()=>go(c.id)}>{c.name}{kk==='offers'&&<span className="tag">HOT</span>}{kk==='veg'&&<span className="tag">FRESH</span>}</button>})}
   </aside>
   <section>
    {cur&&<nav aria-label="Category navigation" style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:12}}><button className="alt" onClick={()=>go(null)}>All categories</button>{cur.parent_id!=null&&<><span>›</span><button className="alt" onClick={()=>go(parent)}>{cats.find(a=>a.id===parent)?.name}</button></>}<span>› {cur.name}</span></nav>}
    <div className="search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" placeholder="Search items..." value={q} onChange={e=>setQ(e.target.value)} aria-label="Search items"/></div>
    {k&&!cur.image_url&&<div className={'cat-banner '+k}>{cur.name}</div>}
    {cur&&cur.image_url&&<div className="cat-photo"><img src={cur.image_url} loading="lazy" alt="" decoding="async"/><b>{cur.name}</b></div>}
    {error&&!ready?<Problem error={error} retry={reload}/>:
     !ready?<Skeletons/>:<>
      {fetchError&&<div className="err" style={{marginBottom:12}}>{fetchError} <button className="alt" onClick={()=>fetchPage(page,items.length===0)}>Retry</button></div>}
      {chooseChild?<><h2 style={{marginBottom:8}}>Shop {cur.name}</h2><p style={{color:'var(--muted)',marginBottom:12}}>Choose a subcategory to see products.</p><CatCarousel items={children.map(c=>({key:c.id,name:c.name,href:'#/store/'+c.id,image_url:c.image_url,icon:catIcon(c.name)}))}/><button className="alt" style={{marginTop:16}} onClick={()=>setShowAll(true)}>View all {cur.name} products</button></>:<>
       {!k&&<div className="sub">{title}</div>}
       {!items.length&&!fetching?<div className="state"><h3>Nothing found</h3><p>{ql?'Try a different word.':'No items in this category yet.'}</p></div>:<div className="grid">{items.map(p=><ProductCard key={p.id} p={p} add={add} chg={chg} qtyInCart={inCart(p.id)}/>)}</div>}
       {fetching&&<p style={{textAlign:'center'}}>Loading products…</p>}
       {more&&<p style={{textAlign:'center'}}><button className="alt" disabled={fetching} onClick={()=>fetchPage(page+1,false)}>Show more</button></p>}
      </>}
     </>}
   </section>
  </div></div>}

/* ---------- Contact ---------- */
function Contact(){
 const [n,setN]=useState(''),[m,setM]=useState(''),[e,setE]=useState('')
 const send=()=>{if(!m.trim())return setE('Please write your message.');setE('')
  const text=`Hello ${BRAND}!\n${m.trim()}${n.trim()?`\n\n- ${n.trim()}`:''}`
  window.open(`https://wa.me/${WA}?text=${encodeURIComponent(text)}`,'_blank','noopener')}
 const rows=[['💬','WhatsApp',<a href={`https://wa.me/${WA}`} target="_blank" rel="noopener">+{WA}</a>],
  CONTACT.address&&['📍','Address',<b>{CONTACT.address}</b>],
  CONTACT.hours&&['🕘','Opening hours',<b>{CONTACT.hours}</b>],
  CONTACT.email&&['✉️','Email',<a href={'mailto:'+CONTACT.email}>{CONTACT.email}</a>],
  CONTACT.instagram&&['📷','Instagram',<a href={CONTACT.instagram} target="_blank" rel="noopener">Follow us</a>],
  CONTACT.facebook&&['👍','Facebook',<a href={CONTACT.facebook} target="_blank" rel="noopener">Visit our page</a>]].filter(Boolean)
 return <div className="wrap">
  <div className="page-head"><h1>Contact us</h1><p>Questions about an order or a product? We're happy to help.</p></div>
  <div className="contact">
   <div className="panel"><h2>Get in touch</h2>
    {rows.map(([ic,l,v])=><div className="info" key={l}><span className="ic">{ic}</span><div><small>{l}</small>{v}</div></div>)}
    <div style={{marginTop:16}}><a className="btn wa" href={`https://wa.me/${WA}`} target="_blank" rel="noopener">Chat on WhatsApp</a></div></div>
   <div className="panel"><h2>Send us a message</h2>
    <label className="lbl" htmlFor="cn">Your name</label><input id="cn" style={{width:'100%'}} value={n} onChange={x=>setN(x.target.value)} placeholder="Name (optional)"/>
    <label className="lbl" htmlFor="cm">Message</label><textarea id="cm" rows={5} style={{width:'100%'}} value={m} onChange={x=>setM(x.target.value)} placeholder="How can we help?"/>
    {e&&<div className="err" style={{marginTop:10}}>{e}</div>}
    <div style={{marginTop:14}}><button className="lg" onClick={send}>Send via WhatsApp</button></div>
    <small style={{display:'block',marginTop:10,color:'var(--muted)'}}>This opens WhatsApp with your message ready to send.</small></div>
  </div></div>}

/* ---------- Basket drawer ---------- */
function Basket({cart,setCart,chg,onClose}){
 const [f,setF]=useState(blankForm),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[done,setDone]=useState(null),[blockedDates,setBlockedDates]=useState([])
 useEffect(()=>{let active=true;sb.from('site_settings').select('value').eq('key','blocked_delivery_dates').maybeSingle().then(r=>{if(!active||r.error)return;setBlockedDates(parseBlockedDeliveryDates(r.data?.value))});return()=>{active=false}},[])
 const base=calc(cart),fee=f.payment_method==='COD'?390:0,t={...base,total:(Math.round(base.total*100)+fee*100)/100},set=k=>e=>setF(x=>({...x,[k]:e.target.value}))
 useEffect(()=>{const k=e=>e.key==='Escape'&&onClose();addEventListener('keydown',k);document.body.style.overflow='hidden';return()=>{removeEventListener('keydown',k);document.body.style.overflow=''}},[onClose])
 async function confirm(){
  setErr('')
  if(!['COD','BANK_TRANSFER'].includes(f.payment_method))return setErr('Please select a payment method')
  if(!f.name.trim()||!f.phone.trim())return setErr('Name and mobile number are required')
  if(!/^\d{3}$/.test(f.postal1)||!/^\d{4}$/.test(f.postal2))return setErr('Please enter a valid postal code (3 digits + 4 digits)')
  if(!f.address.trim())return setErr('Please enter your delivery address')
  if(!f.delivery_date)return setErr('Please choose a delivery date')
  if(f.delivery_date<earliestDeliveryDate())return setErr('Delivery is available from '+earliestDeliveryDate())
  // Re-read the latest admin setting before placing an order, so stale checkout state cannot block an open date.
  const blockedResult=await sb.from('site_settings').select('value').eq('key','blocked_delivery_dates').maybeSingle()
  if(blockedResult.error)return setErr('Could not verify delivery availability. Please try again.')
  const latestBlockedDates=parseBlockedDeliveryDates(blockedResult.data?.value)
  setBlockedDates(latestBlockedDates)
  if(latestBlockedDates.includes(f.delivery_date))return setErr('Delivery is not available on the selected date. Please choose another date.')
  if(!f.delivery_time)return setErr('Please choose a delivery time slot')
  // iOS Safari: open the window synchronously inside the click, BEFORE any await
  const wa=window.open('','_blank')
  if(wa)wa.document.write('<p style="font-family:sans-serif;text-align:center;margin-top:40vh">Placing your order...</p>')
  setBusy(true)
  try{
   const {data,error}=await sb.rpc('place_order_v35',{p_payment_method:f.payment_method,p_name:f.name,p_phone:f.phone,p_address:f.address,
    p_items:cart.map(i=>({name:i.name,price:unit(i),tax:TAX_RATE,qty:i.qty})),p_sub:t.sub,p_tax:t.tax,p_total:t.total,
    p_delivery_date:f.delivery_date,p_delivery_time:f.delivery_time,p_postal_code:`${f.postal1}-${f.postal2}`,p_note:f.note})
   if(error)throw error
   const no=orderNo(data)
   const url=`https://wa.me/${WA}?text=${encodeURIComponent(buildWaMessage(data,no))}`
   setCart([]);setF(blankForm);setDone({no,url})
   if(wa)wa.location.href=url;else window.location.href=url
  }catch(e){if(wa)wa.close();setErr((e&&e.message)||'Could not place the order. Please check your connection and try again.')}
  finally{setBusy(false)}}
 return <><div className="overlay" onClick={onClose}/>
  <aside className="drawer" role="dialog" aria-modal="true" aria-label="Your basket">
   <div className="dh"><h3>Your basket</h3><button className="alt" onClick={onClose}>Close</button></div>
   <div className="db">
    {done?<div className="ok-box"><div className="tick">✓</div><h3>Order {done.no} placed!</h3>
      <p style={{color:'var(--muted)'}}>WhatsApp should open with your order. If it didn't, tap below to send it.</p>
      <a className="btn wa" href={done.url} target="_blank" rel="noopener">Send on WhatsApp</a>
      <p><button className="alt" onClick={onClose}>Continue shopping</button></p></div>
    :!cart.length?<div className="empty"><div style={{fontSize:40}}>🧺</div><p>Your basket is empty.</p><a className="btn" href="#/store" onClick={onClose}>Browse the store</a></div>
    :<>
     {cart.map(i=><div className="ci" key={i.id}><span><b style={{fontSize:14}}>{i.name}</b><br/><small>{yen(unit(i))} × {i.qty}</small></span>
      <span className="stepper"><button className="alt" aria-label="Less" onClick={()=>chg(i.id,-1)}>−</button><b>{i.qty}</b><button className="alt" aria-label="More" onClick={()=>chg(i.id,1)} disabled={i.qty>=i.stock}>+</button></span></div>)}
     <div className="tot"><div className="row"><span>Subtotal</span><span>{yen(t.sub)}</span></div><div className="row"><span>Tax</span><span>{yen(t.tax)}</span></div>
      {fee>0&&<div className="row"><span>COD fee</span><span>{yen(fee)}</span></div>}
      <div className="row"><b>Total</b><b style={{fontSize:18,color:'var(--g-dark)'}}>{yen(t.total)}</b></div></div>
     <p lang="si" style={{margin:"8px 0 14px",padding:"10px 12px",background:"#fff3cd",border:"1px solid #e5b94b",borderLeft:"4px solid #d49a16",borderRadius:8,fontSize:14,lineHeight:1.65,color:"#624400",fontWeight:700,overflowWrap:"anywhere"}}>ඔබ සිටිනා ස්ථානය අනුව Delivery Fee සහ Freezer Fee ඔබට Whatsapp හරහා දැනුම් දෙනු ලැබේ</p>
     <div className="form">
      <input placeholder="Customer name" autoComplete="name" value={f.name} onChange={set('name')}/>
      <input placeholder="Mobile number" inputMode="tel" autoComplete="tel" value={f.phone} onChange={set('phone')}/>
      <div><small style={{fontWeight:600,color:'var(--g-dark)'}}>Postal code</small>
       <div className="row" style={{margin:0,justifyContent:'flex-start',gap:6}}>
        <input inputMode="numeric" maxLength={3} placeholder="123" value={f.postal1} onChange={e=>setF({...f,postal1:e.target.value.replace(/\D/g,'').slice(0,3)})} style={{width:72,textAlign:'center'}}/>
        <b>-</b>
        <input inputMode="numeric" maxLength={4} placeholder="4567" value={f.postal2} onChange={e=>setF({...f,postal2:e.target.value.replace(/\D/g,'').slice(0,4)})} style={{width:84,textAlign:'center'}}/>
       </div></div>
      <textarea placeholder="Delivery address" rows={2} value={f.address} onChange={set('address')}/>
      <div><small style={{fontWeight:600,color:'var(--g-dark)'}}>Delivery date</small>
       <input type="date" min={earliestDeliveryDate()} value={f.delivery_date} onChange={e=>{const selected=e.target.value;if(blockedDates.includes(selected)){setErr('Delivery is not available on this date. Please choose another date.');return}setF(x=>({...x,delivery_date:selected}));setErr('')}}/><small style={{color:'var(--muted)'}}>Dates unavailable for delivery cannot be selected.</small></div>
      <div><small style={{fontWeight:600,color:'var(--g-dark)'}}>Delivery time slot</small>
       <select value={f.delivery_time} onChange={set('delivery_time')}><option value="">Select a time slot</option>{TIME_SLOTS.map(s=><option key={s} value={s}>{s}</option>)}</select></div>
      <div><label htmlFor="payment-method"><b>Payment method (required)</b></label><select id="payment-method" required value={f.payment_method} onChange={set('payment_method')}><option value="">Select payment method</option><option value="COD">Cash on Delivery (COD) + ¥390</option><option value="BANK_TRANSFER">Bank Transfer</option></select></div>
      <textarea placeholder="Note for this order (optional)" rows={2} value={f.note} onChange={set('note')}/>
      {err&&<div className="err" role="alert">{err}</div>}
      <button className="lg" disabled={busy||!f.payment_method} onClick={confirm}>{busy?'Placing order…':'Confirm order → WhatsApp'}</button>
     </div></>}
   </div></aside></>}

/* ---------- snow effect ---------- */
function Snow(){
 const ref=useRef(null)
 useEffect(()=>{
  if(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const cv=ref.current,cx=cv.getContext('2d');let w,h,raf,fl=[],dpr=Math.min(2,window.devicePixelRatio||1)
  const size=()=>{w=innerWidth;h=innerHeight;cv.width=w*dpr;cv.height=h*dpr;cv.style.width=w+'px';cv.style.height=h+'px';cx.setTransform(dpr,0,0,dpr,0,0)}
  const mk=top=>({x:Math.random()*w,y:top?-10:Math.random()*h,r:1.5+Math.random()*3,s:.4+Math.random()*1.1,d:Math.random()*Math.PI*2,v:.5+Math.random()*.8})
  size();const n=w<640?35:70;fl=Array.from({length:n},()=>mk(false))
  const tick=()=>{cx.clearRect(0,0,w,h)
   for(const f of fl){f.d+=.01*f.v;f.y+=f.s;f.x+=Math.sin(f.d)*.6
    if(f.y>h+10){Object.assign(f,mk(true))}
    cx.beginPath();cx.arc(f.x,f.y,f.r,0,6.283);cx.fillStyle='rgba(255,255,255,.95)';cx.fill();cx.lineWidth=1;cx.strokeStyle='rgba(90,145,190,.7)';cx.stroke()}
   raf=requestAnimationFrame(tick)}
  const vis=()=>{cancelAnimationFrame(raf);if(!document.hidden)raf=requestAnimationFrame(tick)}
  addEventListener('resize',size);document.addEventListener('visibilitychange',vis);raf=requestAnimationFrame(tick)
  return()=>{cancelAnimationFrame(raf);removeEventListener('resize',size);document.removeEventListener('visibilitychange',vis)}
 },[])
 return <canvas ref={ref} aria-hidden="true" style={{position:'fixed',left:0,top:0,pointerEvents:'none',zIndex:15}}/>}

/* ---------- Site shell ---------- */
function Site({route}){
 const cat=useCatalog(true)
 const [snow,setSnow]=useState(()=>{try{return localStorage.snow_v1==='on'}catch{return false}})
 useEffect(()=>{sb.from('site_settings').select('value').eq('key','snow').maybeSingle().then(r=>{if(r.error||!r.data)return;const on=r.data.value==='on';setSnow(on);try{localStorage.snow_v1=r.data.value}catch{}}).catch(()=>{})},[])
 const [cart,setCart]=useState(()=>{try{return JSON.parse(localStorage.cart)||[]}catch{return[]}})
 const [open,setOpen]=useState(false),[showTop,setShowTop]=useState(false)
 useEffect(()=>{try{localStorage.cart=JSON.stringify(cart)}catch{}},[cart])
 // drop basket items whose category was switched off (or product removed) once fresh data is in
 useEffect(()=>{const f=()=>setShowTop(window.scrollY>500);addEventListener('scroll',f,{passive:true});return()=>removeEventListener('scroll',f)},[])
 useEffect(()=>{window.scrollTo(0,0)},[route.page,route.cat])
 const add=(p,n=1)=>setCart(c=>{
  const existing=c.find(i=>i.id===p.id)
  if(!p.available||p.stock<1||(existing&&existing.qty>=p.stock))return c
  return existing?c.map(i=>i.id===p.id?{...i,stock:p.stock,qty:Math.min(i.qty+n,p.stock)}:i):[...c,{...p,qty:Math.min(n,p.stock)}]
 })
 const chg=(id,n)=>setCart(c=>c.map(i=>i.id===id?{...i,qty:n>0?Math.max(i.qty,Math.min(i.qty+n,i.stock)):i.qty+n}:i).filter(i=>i.qty>0))
 const close=useCallback(()=>setOpen(false),[])
 return <>
  <Header page={route.page} count={cart.reduce((a,i)=>a+i.qty,0)} openCart={()=>setOpen(true)}/>
  <main>
   {route.page==='home'&&<Home cat={cat}/>}
   {route.page==='store'&&<><Guarantee/><Store cat={cat} cart={cart} add={add} chg={chg} route={route}/></>}
   {route.page==='contact'&&<Contact/>}
  </main>
  <Footer/>
  {snow&&<Snow/>}
  {showTop&&<button className="back-to-top" onClick={()=>window.scrollTo({top:0,behavior:'smooth'})} aria-label="Back to top">↑</button>}
  {open&&<Basket cart={cart} setCart={setCart} chg={chg} onClose={close}/>}
 </>}

const categoryPath=(cats,c)=>!c?'':c.parent_id==null?c.name:`${cats.find(a=>a.id===c.parent_id)?.name||''} / ${c.name}`
const blank={name:'',price:0,tax:TAX_RATE,discount:0,available:true,new_arrival:false,stock:0,category_id:'',description:'',sku:'',image_url:''}
const statusColor={Pending:'#f6a21e',Confirmed:'#3d7a1c',Delivered:'#1d3d10',Cancelled:'#d7263d'}

function DashboardAnalytics({orders,prods,cats,load,setTab,setP}){
 const [period,setPeriod]=useState('30'),[threshold,setThreshold]=useState(3),[stockFilter,setStockFilter]=useState('low'),[query,setQuery]=useState(''),[status,setStatus]=useState('all'),[expanded,setExpanded]=useState(null)
 const day=d=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d))
 const today=day(new Date()), ago=n=>{const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10)}
 const sum=(rows,key)=>rows.reduce((a,o)=>a+(Number(o[key])||0),0)
 const selected=orders.filter(o=>period==='all'||(day(o.created_at)>=ago(Number(period)-1)&&day(o.created_at)<=today))
 const valid=selected.filter(o=>o.status!=='Cancelled'), delivered=valid.filter(o=>o.status==='Delivered')
 const units=valid.reduce((a,o)=>a+(o.items||[]).reduce((b,i)=>b+Number(i.qty||0),0),0)
 const ranked=new Map();valid.forEach(o=>(o.items||[]).forEach(i=>{const r=ranked.get(i.name)||{name:i.name,qty:0,value:0};r.qty+=Number(i.qty)||0;r.value+=(Number(i.qty)||0)*(Number(i.price)||0);ranked.set(i.name,r)}))
 const best=[...ranked.values()].sort((a,b)=>b.qty-a.qty).slice(0,10)
 const stock=prods.filter(p=>Number(p.stock)>0), out=prods.filter(p=>Number(p.stock)<=0), low=stock.filter(p=>Number(p.stock)<=threshold)
 const stockRows=prods.filter(p=>(stockFilter==='all'||(stockFilter==='out'?Number(p.stock)<=0:stockFilter==='hidden'?!p.available:Number(p.stock)>0&&Number(p.stock)<=threshold))&&`${p.name} ${p.product_code||''}`.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>a.stock-b.stock)
 const trend=Array.from({length:period==='7'?7:14},(_,i)=>{const date=ago((period==='7'?7:14)-1-i);return {date,value:sum(orders.filter(o=>o.status!=='Cancelled'&&day(o.created_at)===date),'total')}})
 const max=Math.max(1,...trend.map(x=>x.value)), upcoming=orders.filter(o=>['Pending','Confirmed'].includes(o.status)&&o.delivery_date).sort((a,b)=>a.delivery_date.localeCompare(b.delivery_date)||String(a.delivery_time).localeCompare(String(b.delivery_time)))
 const visible=selected.filter(o=>status==='all'||o.status===status)
 async function exportReport(){try{const X=await lazyXLSX(),wb=X.utils.book_new();X.utils.book_append_sheet(wb,X.utils.json_to_sheet(visible.map(o=>({Order:orderNo(o),Date:day(o.created_at),Status:o.status,Payment:paymentLabel(o.payment_method),Subtotal:Number(o.subtotal),Tax:Number(o.tax),COD:Number(o.cod_fee||0),Total:Number(o.total),Delivery:o.delivery_date,Slot:o.delivery_time}))), 'Orders');X.utils.book_append_sheet(wb,X.utils.json_to_sheet([...ranked.values()]),'Product sales');X.utils.book_append_sheet(wb,X.utils.json_to_sheet(prods.map(p=>({Code:p.product_code,Product:p.name,Stock:p.stock,Price:p.price,Available:p.available}))), 'Inventory');X.writeFile(wb,'sena-kade-report-'+today+'.xlsx')}catch(e){alert('Export failed: '+e.message)}}
 const card=(label,value,detail)=><div className="da-card" key={label}><small>{label}</small><strong>{value}</strong><span>{detail}</span></div>
 return <section className="da"><style>{`.da{margin:18px 0;color:#17351d}.da h2,.da h3{margin:0 0 12px}.da-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}.da-controls{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.da-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:12px;margin-bottom:16px}.da-card,.da-panel{background:white;border:1px solid #dce6dc;border-radius:14px;padding:16px;box-shadow:0 3px 12px #17351d09;min-width:0}.da-card{border-top:3px solid #478449;display:flex;flex-direction:column;gap:6px}.da-card strong{font-size:23px;overflow-wrap:anywhere}.da-card small,.da-card span{color:#65756a;font-size:12px}.da-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:14px;margin-bottom:14px}.da-panel{margin-bottom:14px}.da-two .da-panel{margin:0}.da-table{overflow:auto;max-height:440px}.da-table table{min-width:480px}.da-bar{height:12px;background:#e8f1e6;border-radius:6px;overflow:hidden;flex:1}.da-bar i{display:block;height:100%;background:#478449}.da-trend{display:flex;align-items:flex-end;gap:5px;height:150px;border-bottom:1px solid #dce6dc}.da-col{flex:1;min-width:0;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:4px}.da-col i{width:75%;background:#478449;border-radius:4px 4px 0 0}.da-col small{font-size:9px;white-space:nowrap}.da-line{display:flex;align-items:center;gap:10px;margin:10px 0}.da-line>span{min-width:95px}.da-muted{font-size:12px;color:#65756a}.da input,.da select{max-width:100%}`}</style>
 <div className="da-head"><div><h2>Store overview</h2><div className="da-muted">Sales & inventory intelligence · Japan time · {today}</div></div><div className="da-controls"><select aria-label="Report period" value={period} onChange={e=>setPeriod(e.target.value)}><option value="1">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="all">All loaded orders</option></select><button className="alt" onClick={load}>Refresh</button><button onClick={exportReport}>Export Excel</button></div></div>
 <div className="da-grid">{card('Order value',yen(sum(valid,'total')),'Excludes cancelled; not cash received')}{card('Delivered order value',yen(sum(delivered,'total')),'Delivered status only')}{card('Orders',selected.length,valid.length+' non-cancelled')}{card('Average order value',yen(valid.length?sum(valid,'total')/valid.length:0),'Non-cancelled orders')}{card('Units ordered',units,'Non-cancelled orders')}{card('Tax',yen(sum(valid,'tax')),'Stored order tax')}{card('COD fees',yen(sum(valid,'cod_fee')),'Stored order fees')}{card('Pending orders',orders.filter(o=>o.status==='Pending').length,'All loaded orders')}{card('In stock',stock.length,'Includes hidden products')}{card('Out of stock',out.length,'Zero or negative stock')}{card('Low stock',low.length,'1–'+threshold+' units')}{card('Inventory retail value',yen(stock.reduce((a,p)=>a+unit(p)*Number(p.stock),0)),'Before tax; not cost or profit')}{card('Stock units',stock.reduce((a,p)=>a+Number(p.stock),0),'Current inventory')}{card('Unavailable products',prods.filter(p=>!p.available).length,'Product availability flag')}</div>
 <div className="da-two"><div className="da-panel"><h3>Daily order value · {trend.length} days</h3><div className="da-muted">Non-cancelled orders · hover for exact values</div><div className="da-trend">{trend.map(x=><div className="da-col" key={x.date} title={x.date+' '+yen(x.value)}><i style={{height:(x.value/max*85)+'%'}}/><small>{x.date.slice(5)}</small></div>)}</div><p className="da-muted">Peak: {yen(Math.max(0,...trend.map(x=>x.value)))}</p></div><div className="da-panel"><h3>Order status & payment</h3>{Object.keys(statusColor).map(s=><div className="da-line" key={s}><span>{s}</span><div className="da-bar"><i style={{width:(selected.filter(o=>o.status===s).length/Math.max(1,selected.length)*100)+'%',background:statusColor[s]}}/></div><b>{selected.filter(o=>o.status===s).length}</b></div>)}{['COD','BANK_TRANSFER','unknown'].map(m=>{const r=valid.filter(o=>m==='unknown'?!['COD','BANK_TRANSFER'].includes(o.payment_method):o.payment_method===m);return <div className="da-line" key={m}><span>{paymentLabel(m)}</span><b>{r.length} · {yen(sum(r,'total'))}</b></div>})}</div></div>
 <div className="da-two"><div className="da-panel"><h3>Top selling products</h3><div className="da-table"><table><thead><tr><th>Product</th><th>Qty</th><th>Value before tax</th></tr></thead><tbody>{best.map(r=><tr key={r.name}><td>{r.name}</td><td>{r.qty}</td><td>{yen(r.value)}</td></tr>)}{!best.length&&<tr><td colSpan={3}>No sales in this period.</td></tr>}</tbody></table></div></div><div className="da-panel"><h3>Category inventory</h3><div className="da-table"><table><thead><tr><th>Category</th><th>Products</th><th>Out</th><th>Units</th></tr></thead><tbody>{[...cats,{id:null,name:'Uncategorised'}].map(c=>{const r=prods.filter(p=>c.id===null?!cats.some(k=>k.id===p.category_id):p.category_id===c.id);return <tr key={c.id??'none'}><td>{c.name}</td><td>{r.length}</td><td>{r.filter(p=>Number(p.stock)<=0).length}</td><td>{r.reduce((a,p)=>a+Math.max(0,Number(p.stock)||0),0)}</td></tr>})}</tbody></table></div></div></div>
 <div className="da-panel"><div className="da-head"><h3>Inventory alerts & restocking</h3><div className="da-controls"><select value={stockFilter} onChange={e=>setStockFilter(e.target.value)}><option value="low">Low stock</option><option value="out">Out of stock</option><option value="hidden">Unavailable</option><option value="all">All products</option></select><label>Low threshold <input type="number" min="1" max="999" value={threshold} style={{width:70}} onChange={e=>setThreshold(Math.max(1,Number(e.target.value)||1))}/></label><input placeholder="Search product / code" value={query} onChange={e=>setQuery(e.target.value)}/></div></div><div className="da-table"><table><thead><tr><th>Code</th><th>Product</th><th>Stock</th><th>Action</th></tr></thead><tbody>{stockRows.map(p=><tr key={p.id}><td>{p.product_code||'-'}</td><td>{p.name}</td><td>{p.stock}</td><td><button className="alt" onClick={()=>{setP(p);setTab('p')}}>Edit / restock</button></td></tr>)}{!stockRows.length&&<tr><td colSpan={4}>No matching products.</td></tr>}</tbody></table></div></div>
 <div className="da-panel"><h3>Delivery queue · {upcoming.length} open</h3><div className="da-table"><table><thead><tr><th>Delivery</th><th>Order</th><th>Customer</th><th>Status</th></tr></thead><tbody>{upcoming.map(o=><tr key={o.id}><td>{o.delivery_date} · {o.delivery_time} {o.delivery_date<today?' · Overdue':''}</td><td><a href={'#/invoice/'+o.id} target="_blank" rel="noopener">{orderNo(o)}</a></td><td>{o.customer_name}</td><td>{o.status}</td></tr>)}{!upcoming.length&&<tr><td colSpan={4}>No open deliveries.</td></tr>}</tbody></table></div></div>
 <div className="da-panel"><div className="da-head"><h3>Order explorer</h3><select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All statuses</option>{Object.keys(statusColor).map(s=><option key={s}>{s}</option>)}</select><button className="alt" onClick={()=>setTab('o')}>Manage orders</button></div><div className="da-table"><table><thead><tr><th>Order</th><th>Customer</th><th>Payment</th><th>Total</th><th>Status</th><th>Details</th></tr></thead><tbody>{visible.map(o=><OrderPreview key={o.id} o={o} open={expanded===o.id} toggle={()=>setExpanded(expanded===o.id?null:o.id)}/>)}{!visible.length&&<tr><td colSpan={6}>No matching orders.</td></tr>}</tbody></table></div></div>
 <p className="da-muted">Reports use loaded database records. Order values are not verified payments; cost, profit and delivery/freezer charges are not tracked here. Historical product sales are grouped by saved item name.</p></section>
}
function OrderPreview({o,open,toggle}){return <><tr><td><a href={'#/invoice/'+o.id} target="_blank" rel="noopener">{orderNo(o)}</a></td><td>{o.customer_name}</td><td>{paymentLabel(o.payment_method)}</td><td>{yen(o.total)}</td><td>{o.status}</td><td><button className="alt" onClick={toggle}>{open?'Hide':'View'}</button></td></tr>{open&&<tr><td colSpan={6}><b>{o.phone} · {o.postal_code} {o.address}</b><p>Delivery: {o.delivery_date} {o.delivery_time} · {o.order_note||'No note'}</p>{(o.items||[]).map((i,n)=><div key={n}>{i.name} × {i.qty} — {yen(i.price*i.qty)}</div>)}<p>Subtotal {yen(o.subtotal)} · Tax {yen(o.tax)} · COD {yen(o.cod_fee||0)}</p></td></tr>}</>}

function Admin(){
 const [user,setUser]=useState(null),[em,setEm]=useState(''),[pw,setPw]=useState(''),[tab,setTab]=useState('d')
 const [cats,setCats]=useState([]),[prods,setProds]=useState([]),[orders,setOrders]=useState([]),[p,setP]=useState(blank),[cn,setCn]=useState(''),[pq,setPq]=useState('')
 const [orderRange,setOrderRange]=useState('2'),[ordersLoading,setOrdersLoading]=useState(false),[ordersHasMore,setOrdersHasMore]=useState(false)
 const [filterMain,setFilterMain]=useState(''),[filterSub,setFilterSub]=useState(''),[productsLoading,setProductsLoading]=useState(false),[productsLoaded,setProductsLoaded]=useState(false),[productsError,setProductsError]=useState('')
 const [parentId,setParentId]=useState('')
 const [subName,setSubName]=useState('')
 const [snowOn,setSnowOn]=useState(false)
 const [blockedDates,setBlockedDates]=useState([]),[newBlockedDate,setNewBlockedDate]=useState(''),[blockedBusy,setBlockedBusy]=useState(false),[blockedNote,setBlockedNote]=useState('')
 useEffect(()=>{if(user){sb.from('site_settings').select('value').eq('key','snow').maybeSingle().then(r=>setSnowOn(r.data?.value==='on'));sb.from('site_settings').select('value').eq('key','blocked_delivery_dates').maybeSingle().then(r=>setBlockedDates(parseBlockedDeliveryDates(r.data?.value))) }},[user])
 async function saveBlockedDates(next){setBlockedBusy(true);setBlockedNote('');try{const r=await sb.from('site_settings').upsert({key:'blocked_delivery_dates',value:JSON.stringify(next)});if(r.error)throw r.error;setBlockedDates(next);setBlockedNote('Unavailable delivery dates saved successfully.')}catch(e){setBlockedNote('Could not save: '+e.message)}finally{setBlockedBusy(false)}}
 async function toggleSnow(){const v=snowOn?'off':'on';const r=await sb.from('site_settings').upsert({key:'snow',value:v});if(r.error)return alert('Could not save: '+r.error.message+'\n\nRun add-snow-setting.sql in Supabase first.');setSnowOn(!snowOn);try{localStorage.snow_v1=v}catch{}}
 const [ecId,setEcId]=useState(null),[ecName,setEcName]=useState(''),[syncDel,setSyncDel]=useState(true)
 useEffect(()=>{sb.auth.getSession().then(r=>setUser(r.data.session?.user||null))},[])
 const ORDER_PAGE_SIZE=20
 async function loadOrders(reset=true){
  if(ordersLoading)return
  setOrdersLoading(true)
  try{
   const offset=reset?0:orders.length
   let q=sb.from('orders')
    .select('id,created_at,customer_name,phone,total,status')
    .order('created_at',{ascending:false})
   if(orderRange!=='all'){
    const since=new Date();since.setDate(since.getDate()-Number(orderRange));
    q=q.gte('created_at',since.toISOString())
   }
   const r=await q.range(offset,offset+ORDER_PAGE_SIZE-1)
   if(r.error)throw r.error
   const rows=r.data||[]
   setOrders(prev=>reset?rows:[...prev,...rows])
   setOrdersHasMore(rows.length===ORDER_PAGE_SIZE)
  }catch(e){console.error('Could not load orders:',e);if(reset)setOrders([]);setOrdersHasMore(false)}
  finally{setOrdersLoading(false)}
 }
 const load=()=>{invalidateCatalogCache();sb.from('categories').select('id,name,parent_id,active,image_url').order('name').then(r=>setCats(r.data||[]));loadOrders(true)}
 async function loadProductsForCategory(main=filterMain,sub=filterSub){
  if(!main){setProds([]);setProductsLoaded(false);setProductsError('');return}
  setProductsLoading(true);setProductsError('');
  try{
   let q=sb.from('products').select('id,product_code,name,price,tax,discount,available,new_arrival,stock,category_id,description,sku,image_url').order('id',{ascending:false});
   if(main==='uncategorized')q=q.is('category_id',null);
   else if(sub==='main-only')q=q.eq('category_id',Number(main));
   else if(sub)q=q.eq('category_id',Number(sub));
   else {const childIds=cats.filter(c=>String(c.parent_id)===String(main)).map(c=>c.id);q=q.in('category_id',[Number(main),...childIds]);}
   const r=await q;if(r.error)throw r.error;setProds(r.data||[]);setProductsLoaded(true);
  }catch(e){setProductsError(e.message||'Could not load products');setProds([]);setProductsLoaded(false)}
  finally{setProductsLoading(false)}
 }
 useEffect(()=>{if(user){invalidateCatalogCache();sb.from('categories').select('id,name,parent_id,active,image_url').order('name').then(r=>setCats(r.data||[]))}},[user])
 useEffect(()=>{if(user)loadOrders(true)},[user,orderRange])
 useEffect(()=>{if(user&&tab==='p'&&filterMain)loadProductsForCategory(filterMain,filterSub)},[user,tab,filterMain,filterSub])
 async function login(){const {data,error}=await sb.auth.signInWithPassword({email:em,password:pw});error?alert(error.message):setUser(data.user)}
 async function save(){const {id,created_at,...row}=p;row.category_id=row.category_id||null;row.tax=TAX_RATE
  const r=id?await sb.from('products').update(row).eq('id',id):await sb.from('products').insert(row)
  if(r.error)return alert(r.error.message);setP(blank);load();if(filterMain)loadProductsForCategory()}
 async function quick(x,field,value){const r=await sb.from('products').update({[field]:value}).eq('id',x.id);if(r.error)return alert(r.error.message);invalidateCatalogCache();if(filterMain)loadProductsForCategory()}
 async function exportExcel(){
  const XLSX=await lazyXLSX()
  const all=await sb.from('products').select('id,product_code,name,price,tax,discount,available,new_arrival,stock,category_id,description,sku,image_url').order('id',{ascending:false});if(all.error)return alert(all.error.message)
  const rows=all.data.map(x=>{const c=cats.find(c=>c.id===x.category_id);return ({
   'Product ID':x.product_code||'',
   'Item Name':x.name,
   'Price (JPY)':x.price,
   'Tax %':TAX_RATE,
   'Discount (JPY)':x.discount||0,
   'Stock':x.stock,
   'Category':c?.parent_id!=null?(cats.find(a=>a.id===c.parent_id)?.name||''):(c?.name||''),
   'Subcategory':c?.parent_id!=null?c.name:'',
   'Available':x.available?'Yes':'No'
  })})
  const ws=XLSX.utils.json_to_sheet(rows)
  ws['!cols']=[{wch:14},{wch:36},{wch:12},{wch:8},{wch:10},{wch:8},{wch:24},{wch:24},{wch:11}]
  const wb=XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb,ws,'Products')
  XLSX.writeFile(wb,'sena-kade-products-'+new Date().toISOString().slice(0,10)+'.xlsx')
 }
 async function importExcel(e){
  const input=e.target,file=input.files[0];if(!file)return
  try{
   const XLSX=await lazyXLSX()
   const buf=await file.arrayBuffer()
   const wb=XLSX.read(buf,{type:'array'})
   const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''})
   if(!rows.length)return alert('The Excel file has no rows.')
   if(!('Product ID' in rows[0]))return alert('This file has no "Product ID" column. Please use a file exported from this website (keep the header row).')
   // always compare against the live database, not what is on screen
   const [pr,cr]=await Promise.all([sb.from('products').select('*'),sb.from('categories').select('*')])
   if(pr.error||cr.error)throw new Error((pr.error||cr.error).message)
   const dbProds=pr.data,dbCats=cr.data
   const errors=[],warns=[],updates=[],creates=[],keep=new Set()
   const availv=(row,fb,line)=>{const v=String(row['Available']??'').trim().toLowerCase();if(!v)return fb;if(['yes','y','true','1','available'].includes(v))return true;if(['no','n','false','0','unavailable'].includes(v))return false;errors.push(`Row ${line}: "Available" must be Yes or No (found "${row['Available']}")`);return fb}
   const numv=(row,key,fb,line)=>{const v=row[key];if(v===''||v==null)return fb;const x=Number(v);if(!Number.isFinite(x)){errors.push(`Row ${line}: "${key}" must be a number (found "${v}")`);return fb}return x}
   rows.forEach((row,i)=>{
    const line=i+2
    const code=String(row['Product ID']??'').trim()
    const name=String(row['Item Name']??'').trim()
    if(!code&&!name)return
    const mainName=String(row['Category']??'').trim()
    const subName=String(row['Subcategory']??'').trim()
    const catName=subName?`${mainName} / ${subName}`:mainName
    const cat=catName?dbCats.find(c=>categoryPath(dbCats,c).toLowerCase()===catName.toLowerCase()):null
    if(catName&&!cat)warns.push(`Row ${line}: category "${catName}" does not exist${code?' (category left as it was)':' (new product will have no category)'}`)
    if(code){
     const m=dbProds.find(x=>(x.product_code||'').trim().toLowerCase()===code.toLowerCase())
     if(!m){errors.push(`Row ${line}: Product ID "${code}" does not exist`);return}
     if(keep.has(m.id)){errors.push(`Row ${line}: Product ID "${code}" appears more than once`);return}
     keep.add(m.id)
     updates.push({id:m.id,upd:{
      name:name||m.name,
      price:numv(row,'Price (JPY)',m.price,line),
      tax:TAX_RATE,
      discount:numv(row,'Discount (JPY)',m.discount||0,line),
      stock:numv(row,'Stock',m.stock,line),
      category_id:catName&&cat?cat.id:m.category_id,
      available:availv(row,m.available,line)}})
    }else{
     creates.push({name,
      price:numv(row,'Price (JPY)',0,line),
      tax:TAX_RATE,
      discount:numv(row,'Discount (JPY)',0,line),
      stock:numv(row,'Stock',0,line),
      category_id:cat?cat.id:null,available:availv(row,true,line),new_arrival:false})
    }
   })
   if(errors.length)return alert('Nothing was changed. Please fix these problems in the Excel file and upload again:\n\n'+errors.slice(0,20).join('\n')+(errors.length>20?`\n...and ${errors.length-20} more`:''))
   const toDelete=syncDel?dbProds.filter(x=>!keep.has(x.id)):[]
   const list=a=>a.slice(0,12).map(x=>'  - '+x).join('\n')+(a.length>12?`\n  ...and ${a.length-12} more`:'')
   let msg=`Excel import summary\n\nUpdate existing products: ${updates.length}\nAdd new products: ${creates.length}`
   if(creates.length)msg+='\n'+list(creates.map(x=>x.name))
   msg+=`\nDelete products: ${toDelete.length}`
   if(toDelete.length)msg+='\n'+list(toDelete.map(x=>`${x.product_code||'-'}  ${x.name}`))
   if(warns.length)msg+='\n\nWarnings:\n'+warns.slice(0,10).join('\n')
   msg+=toDelete.length?'\n\nDeleted products CANNOT be restored. Continue?':'\n\nContinue?'
   if(!confirm(msg))return
   let failed=0
   for(let i=0;i<updates.length;i+=10){
    const rs=await Promise.all(updates.slice(i,i+10).map(u=>sb.from('products').update(u.upd).eq('id',u.id)))
    failed+=rs.filter(r=>r.error).length}
   if(creates.length){const r=await sb.from('products').insert(creates);if(r.error){failed+=creates.length;alert('Could not add new products: '+r.error.message)}}
   if(toDelete.length){const ids=toDelete.map(x=>x.id);for(let i=0;i<ids.length;i+=100){const r=await sb.from('products').delete().in('id',ids.slice(i,i+100));if(r.error){failed+=1;alert('Could not delete some products: '+r.error.message)}}}
   load()
   alert(`Done.\nUpdated: ${updates.length}\nAdded: ${creates.length}\nDeleted: ${toDelete.length}`+(failed?`\n\n${failed} operation(s) failed - please check and try again.`:''))
  }catch(err){alert('Could not read that file: '+err.message)}
  finally{input.value=''}
 }
 const [imageBusy,setImageBusy]=useState(false),[imageInfo,setImageInfo]=useState('')
 async function catPhoto(c,e){const file=e.target.files[0];e.target.value='';if(!file||imageBusy)return;setImageBusy(true);try{const v=await uploadOptimized(file,300,30000);const r=await sb.from('categories').update({image_url:v.url}).eq('id',c.id);if(r.error)throw r.error;load();alert('Image saved: '+Math.round(v.before/1024)+' KB → '+Math.round(v.after/1024)+' KB')}catch(err){alert(err.message)}finally{setImageBusy(false)}}
 async function upload(e){const file=e.target.files[0];e.target.value='';if(!file||imageBusy)return;setImageBusy(true);setImageInfo('Optimizing image…');try{const v=await uploadOptimized(file,400,45000);setP(old=>({...old,image_url:v.url}));setImageInfo(Math.round(v.before/1024)+' KB → '+Math.round(v.after/1024)+' KB')}catch(err){setImageInfo('Upload failed: '+err.message)}finally{setImageBusy(false)}}
 useEffect(()=>{if(!p.id)return;const k=e=>e.key==='Escape'&&setP(blank);addEventListener('keydown',k);return()=>removeEventListener('keydown',k)},[p.id])
 const selectedCategory=cats.find(c=>String(c.id)===String(p.category_id))
 const mainCategoryId=String(selectedCategory?.parent_id??selectedCategory?.id??'')
 const productChildren=cats.filter(c=>c.parent_id!=null&&String(c.parent_id)===mainCategoryId)
 const num=k=>e=>setP({...p,[k]:e.target.value===''?'':Number(e.target.value)})
 if(!user)return <div style={{padding:24,maxWidth:360,margin:'60px auto'}} className="form kv">
  <img src={logo} alt="" width="60" style={{borderRadius:'50%',margin:'0 auto'}}/>
  <h2 style={{textAlign:'center'}}>Sena Kade Admin</h2>
  <input placeholder="Email" value={em} onChange={e=>setEm(e.target.value)}/>
  <input type="password" placeholder="Password" value={pw} onChange={e=>setPw(e.target.value)}/>
  <button onClick={login}>Sign in</button></div>

 const low=prods.filter(x=>x.stock<=3)
 const todays=orders.filter(o=>isToday(o.created_at))
 const todaySales=todays.reduce((a,o)=>a+Number(o.total),0)
 const filterChildren=cats.filter(c=>c.parent_id!=null&&String(c.parent_id)===filterMain)
 const pshown=prods.filter(x=>{
  const id=x.category_id==null?'':String(x.category_id)
  const matches= !filterMain || (filterMain==='uncategorized' ? !id : filterSub==='main-only' ? id===filterMain : filterSub ? id===filterSub : id===filterMain||filterChildren.some(c=>String(c.id)===id))
  return matches&&x.name.toLowerCase().includes(pq.toLowerCase())
 })

 return <div style={{padding:16,maxWidth:1200,margin:'0 auto'}}>
  <div className="tabs"><a className="btn light" style={{padding:'9px 16px'}} href="#/">← Website</a>{[['d','Dashboard'],['p','Products'],['c','Categories'],['o','Orders'],['x','Delivery Dates'],['i','Image Optimization']].map(([k,l])=><button key={k} className={tab===k?'':'alt'} onClick={()=>setTab(k)}>{l}</button>)}
   <button className="alt" onClick={()=>{sb.auth.signOut();setUser(null)}}>Sign out</button></div>

  {tab==='i'&&<ImageOptimization cats={cats} load={load}/>}
  {tab==='x'&&<section className="kv">
   <h2>Unavailable delivery dates</h2>
   <p>Choose dates when customers must not be able to place delivery orders. These dates will be blocked in the customer checkout.</p>
   <div className="row" style={{justifyContent:'flex-start',gap:8,flexWrap:'wrap'}}>
    <input type="date" min={earliestDeliveryDate()} value={newBlockedDate} onChange={e=>setNewBlockedDate(e.target.value)} style={{maxWidth:220}}/>
    <button disabled={!newBlockedDate||blockedDates.includes(newBlockedDate)||blockedBusy} onClick={()=>{saveBlockedDates([...blockedDates,newBlockedDate].sort());setNewBlockedDate('')}}>Block date</button>
   </div>
   <p aria-live="polite">{blockedNote}</p>
   <h3>Blocked dates ({blockedDates.length})</h3>
   {!blockedDates.length?<p>No delivery dates are currently blocked.</p>:<div className="admin-scroll"><table><thead><tr><th>Date</th><th>Action</th></tr></thead><tbody>{blockedDates.slice().sort().map(d=><tr key={d}><td>{d}</td><td><button className="del" disabled={blockedBusy} onClick={()=>{if(confirm('Allow customers to select '+d+' again?'))saveBlockedDates(blockedDates.filter(x=>x!==d))}}>Unblock</button></td></tr>)}</tbody></table></div>}
  </section>}

  {tab==='d'&&<>
   <div className="kv" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><div><b>Snow effect</b><br/><small>Customer website display setting</small></div><button className={snowOn?'':'alt'} onClick={toggleSnow}>{snowOn?'ON – tap to turn off':'OFF – tap to turn on'}</button></div>
   <div className="stat-grid">
    <div className="kv"><small>Categories</small><h2>{cats.length}</h2></div>
    <div className="kv"><small>Orders loaded (last 2 days)</small><h2>{orders.length}</h2></div>
    <div className="kv"><small>Sales in loaded orders</small><h2>{yen(todaySales)}</h2></div>
   </div>
   <div className="section-title">Recent orders</div>
   <small style={{color:'var(--muted)'}}>Only summary information is loaded. Open an invoice to retrieve full order details.</small>
   <div className="admin-scroll"><table><thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th></tr></thead><tbody>
    {orders.slice(0,8).map(o=><tr key={o.id}><td><a href={'#/invoice/'+o.id} target="_blank" rel="noopener" style={{color:'var(--pink)',fontWeight:700,textDecoration:'underline'}}>{orderNo(o)}</a></td><td>{o.customer_name}<br/><small>{o.phone}</small></td><td>{yen(o.total)}</td><td><span className="chip" style={{background:statusColor[o.status]}}>{o.status}</span></td></tr>)}
    {!orders.length&&<tr><td colSpan={4}>No recent orders.</td></tr>}
   </tbody></table></div>
   <p className="da-muted">Product stock, sales breakdowns and detailed order information are not loaded automatically. Open Products or Orders when needed.</p>
  </>}

  {tab==='p'&&<>{p.id&&<div className="overlay" onClick={()=>setP(blank)}/>}<div className={'form kv'+(p.id?' edit-modal':'')} role={p.id?'dialog':undefined} style={p.id?{position:'fixed',top:'50%',left:'50%',transform:'translate(-50%,-50%)',width:'min(560px,94vw)',maxWidth:'none',maxHeight:'90vh',overflow:'auto',zIndex:41,margin:0,boxShadow:'0 20px 60px rgba(0,0,0,.35)',borderRadius:18}:undefined}><h3>{p.id?'Edit product':'Add new product'}</h3>
   <div><small style={{fontWeight:700,color:'var(--navy)'}}>Product ID</small>
    {p.id?<b style={{color:'var(--pink)'}}>{p.product_code||'-'}</b>:<i style={{color:'var(--muted)'}}>Auto-generated after you add the product</i>}</div>
   <div><small style={{fontWeight:700,color:'var(--navy)'}}>Item name</small><input placeholder="e.g. Araliya Sudu Kekulu - 5Kg" value={p.name} onChange={e=>setP({...p,name:e.target.value})}/></div>
   <div><small style={{fontWeight:700,color:'var(--navy)'}}>Price (JPY)</small><input type="number" value={p.price} onChange={num('price')}/></div>
   <div><small style={{fontWeight:700,color:'var(--navy)'}}>Tax %</small><input type="number" value={TAX_RATE} readOnly/></div>
   <div><small style={{fontWeight:700,color:'var(--navy)'}}>Discount (¥ amount off)</small><input type="number" value={p.discount} onChange={num('discount')}/></div>
   <div><small style={{fontWeight:700,color:'var(--navy)'}}>Stock quantity</small><input type="number" value={p.stock} onChange={num('stock')}/></div>
   <div><small style={{fontWeight:700,color:'var(--navy)'}}>Main Category</small>
    <select value={mainCategoryId} onChange={e=>setP({...p,category_id:cats.find(c=>String(c.id)===e.target.value)?.id??''})}><option value="">No category</option>{cats.filter(c=>c.parent_id==null).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
   <div><small style={{fontWeight:700,color:'var(--navy)'}}>Subcategory (optional)</small>
    <select disabled={!mainCategoryId||!productChildren.length} value={selectedCategory?.parent_id!=null?String(selectedCategory.id):''} onChange={e=>setP({...p,category_id:productChildren.find(c=>String(c.id)===e.target.value)?.id??(cats.find(c=>String(c.id)===mainCategoryId)?.id??'')})}><option value="">{!mainCategoryId?'Select main category first':!productChildren.length?'No subcategories available':'No subcategory / main category only'}</option>{productChildren.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
   <div><small style={{fontWeight:700,color:'var(--navy)'}}>SKU / barcode</small><input value={p.sku||''} onChange={e=>setP({...p,sku:e.target.value})}/></div>
   <div><small style={{fontWeight:700,color:'var(--navy)'}}>Description</small><textarea value={p.description||''} onChange={e=>setP({...p,description:e.target.value})}/></div>
   <label><input type="checkbox" checked={p.available} onChange={e=>setP({...p,available:e.target.checked})}/> Available</label>
   <label><input type="checkbox" checked={!!p.new_arrival} onChange={e=>setP({...p,new_arrival:e.target.checked})}/> Mark as New Arrival</label>
   <div><small style={{fontWeight:700,color:'var(--navy)'}}>Product image</small><input type="file" accept="image/*" disabled={imageBusy} onChange={upload}/><small>{imageInfo}</small>{p.image_url&&<img src={p.image_url} width="80" alt="" style={{display:'block',marginTop:6}}/>}</div>
   <div className="row"><button disabled={imageBusy} onClick={save}>{p.id?'Save changes':'Add product'}</button>{p.id&&<button className="alt" disabled={imageBusy} onClick={()=>setP(blank)}>Cancel</button>}</div></div>

   <div className="row" style={{marginBottom:10,gap:8,flexWrap:'wrap',justifyContent:'flex-start'}}>
    <input placeholder="Search products..." value={pq} onChange={e=>setPq(e.target.value)} style={{width:'100%',maxWidth:320}}/>
    <select aria-label="Filter by main category" value={filterMain} onChange={e=>{setFilterMain(e.target.value);setFilterSub('');setProds([]);setProductsLoaded(false)}} style={{maxWidth:'100%'}}><option value="">Select category</option>{cats.filter(c=>c.parent_id==null).map(c=><option key={c.id} value={String(c.id)}>{c.name}</option>)}<option value="uncategorized">Uncategorized</option></select>
    {filterMain&&filterMain!=='uncategorized'&&filterChildren.length>0&&<select aria-label="Filter by subcategory" value={filterSub} onChange={e=>setFilterSub(e.target.value)} style={{maxWidth:'100%'}}><option value="">All subcategories</option><option value="main-only">Main category only</option>{filterChildren.map(c=><option key={c.id} value={String(c.id)}>{c.name}</option>)}</select>}
    <button className="alt" onClick={()=>{setFilterMain('');setFilterSub('');setPq('');setProds([]);setProductsLoaded(false)}}>Clear filters</button>
    <small aria-live="polite">{productsLoading?'Loading selected category…':productsError?'Error: '+productsError:productsLoaded?`Showing ${pshown.length} products in selected category`:'Select a category to load its products.'}</small>
    <button className="alt" onClick={exportExcel}>Export all to Excel</button>
    <label className="alt" style={{display:'inline-flex',alignItems:'center',padding:'8px 14px',borderRadius:8,cursor:'pointer',margin:0}}>
     Import from Excel
     <input type="file" accept=".xlsx,.xls" onChange={importExcel} style={{display:'none'}}/>
    </label>
    <label style={{display:'inline-flex',alignItems:'center',gap:6,fontSize:13,margin:0,color:'var(--red)',fontWeight:600}}>
     <input type="checkbox" checked={syncDel} onChange={e=>setSyncDel(e.target.checked)} style={{padding:0}}/> Delete products missing from the Excel file
    </label>
   </div>
   <small style={{display:'block',marginBottom:10,color:'var(--muted)'}}>Excel rules: a row with a Product ID updates that product. A row with an empty Product ID is added as a new product (add its photo afterwards with Edit). A product whose row you removed from the file is deleted when the box above is ticked.</small>
   {productsLoaded&&<table><thead><tr><th>Product ID</th><th>Item</th><th>Price</th><th>Discount</th><th>Stock</th><th>Status</th><th>Actions</th></tr></thead><tbody>{pshown.map(x=><tr key={x.id}>
    <td style={{fontWeight:700,color:'var(--pink)',whiteSpace:'nowrap'}}>{x.product_code||'-'}</td>
    <td>{x.name}{x.new_arrival&&<span className="chip" style={{background:'var(--green)',marginLeft:6}}>NEW</span>}</td>
    <td>{yen(x.price)}</td><td>{x.discount?yen(x.discount):'-'}</td><td style={{color:x.stock<=3?'var(--red)':'inherit'}}>{x.stock}</td>
    <td>{x.available?<span className="chip" style={{background:'var(--green)'}}>Available</span>:<span className="chip" style={{background:'var(--red)'}}>Unavailable</span>}</td>
    <td><div className="actions">
     <button className="ghost alt" disabled={imageBusy} onClick={()=>setP(x)}>Edit</button>
     <button className="ghost alt" onClick={()=>quick(x,'available',!x.available)}>{x.available?'Mark unavailable':'Mark available'}</button>
     <button className="del" onClick={async()=>{if(confirm('Delete this product?')){const r=await sb.from('products').delete().eq('id',x.id);if(r.error)alert(r.error.message);else{invalidateCatalogCache();loadProductsForCategory()}}}}>Delete</button>
    </div></td></tr>)}{!pshown.length&&<tr><td colSpan={7}>No products in this category.</td></tr>}</tbody></table>}{!productsLoaded&&!productsLoading&&<div className="kv">Choose a main category or Uncategorized to load products. All products are not loaded automatically.</div>}</>}

  {tab==='c'&&<>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,280px),1fr))',gap:16,marginBottom:16}}>
    <div style={{border:'1px solid var(--line)',borderRadius:12,padding:16}}><h3>Add Main Category</h3><div style={{display:'grid',gap:8}}><input placeholder="Main category name" value={cn} onChange={e=>setCn(e.target.value)}/><button disabled={!cn.trim()} onClick={async()=>{if(!cn.trim())return;const r=await sb.from('categories').insert({name:cn.trim(),parent_id:null});if(r.error)return alert(r.error.message);setCn('');load()}}>Add Main Category</button></div></div>
    <div style={{border:'1px solid var(--line)',borderRadius:12,padding:16}}><h3>Add Subcategory</h3><div style={{display:'grid',gap:8}}><select value={parentId} onChange={e=>setParentId(e.target.value)}><option value="">Select main category</option>{cats.filter(c=>c.parent_id==null).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><input placeholder="Subcategory name" value={subName} onChange={e=>setSubName(e.target.value)}/><button disabled={!subName.trim()||!cats.some(c=>c.parent_id==null&&String(c.id)===parentId)} onClick={async()=>{const parent=cats.find(c=>c.parent_id==null&&String(c.id)===parentId);if(!parent||!subName.trim())return;const r=await sb.from('categories').insert({name:subName.trim(),parent_id:parent.id});if(r.error)return alert(r.error.message);setSubName('');load()}}>Add Subcategory</button></div></div>
   </div>
   <div className="admin-scroll"><table><tbody>{cats.filter(c=>c.parent_id==null).flatMap(c=>[c,...cats.filter(a=>a.parent_id===c.id)]).map(c=><tr key={c.id}>
    <td style={{width:76}}>{c.image_url?<img src={c.image_url} loading="lazy" decoding="async" alt="" width="64" height="64" style={{objectFit:'cover',borderRadius:10,display:'block'}}/>:<div style={{width:64,height:64,borderRadius:10,background:'var(--tint)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:12,color:'var(--muted)'}}>No photo</div>}</td>
    <td>{ecId===c.id?<input value={ecName} onChange={e=>setEcName(e.target.value)} style={{width:'100%'}}/>:<span>{c.parent_id!=null?'↳ ':''}{c.name}{c.parent_id!=null&&<small> (subcategory)</small>}</span>}</td>
    <td><div className="actions">
     {ecId===c.id?<>
      <button className="ghost alt" onClick={async()=>{if(!ecName.trim())return alert('Category name required');const r=await sb.from('categories').update({name:ecName.trim()}).eq('id',c.id);if(r.error)return alert(r.error.message);setEcId(null);load()}}>Save</button>
      <button className="ghost alt" onClick={()=>setEcId(null)}>Cancel</button></>
      :<>
      <button className={c.active===false?'del':''} style={{padding:'4px 10px',fontSize:13}} title="Show or hide this category and its items on the store" onClick={async()=>{const r=await sb.from('categories').update({active:c.active===false}).eq('id',c.id);if(r.error)return alert('Could not save: '+r.error.message+(/active/.test(r.error.message)?'\n\nRun add-category-active.sql in Supabase first.':''));load()}}>{c.active===false?'OFF (hidden)':'ON (visible)'}</button>
      <label className="ghost alt" style={{display:'inline-flex',alignItems:'center',padding:'4px 8px',cursor:'pointer',margin:0,border:'1px solid var(--line)',borderRadius:10,fontWeight:600,fontSize:13}}>{c.image_url?'Change photo':'Add photo'}<input type="file" accept="image/*" style={{display:'none'}} onChange={e=>catPhoto(c,e)}/></label>
      {c.image_url&&<button className="ghost alt" onClick={async()=>{const r=await sb.from('categories').update({image_url:null}).eq('id',c.id);if(r.error)return alert(r.error.message);load()}}>Remove photo</button>}
      <button className="ghost alt" onClick={()=>{setEcId(c.id);setEcName(c.name)}}>Rename</button>
      <button className="del" onClick={async()=>{if(confirm('Delete category? Its items stay, uncategorised.')){const r=await sb.from('categories').delete().eq('id',c.id);if(r.error)return alert(r.error.message);load()}}}>Delete</button></>}
    </div></td></tr>)}</tbody></table></div></>}

  {tab==='o'&&<>
   <div className="row" style={{justifyContent:'space-between',gap:10,flexWrap:'wrap',marginBottom:12}}>
    <div><b>Orders</b><br/><small style={{color:'var(--muted)'}}>Showing {orders.length} orders{orderRange==='all'?' (all dates)':` from the last ${orderRange} days`}.</small></div>
    <div className="row" style={{gap:8,flexWrap:'wrap'}}>
     <label style={{margin:0}}>Date range <select value={orderRange} onChange={e=>setOrderRange(e.target.value)}><option value="2">Last 2 days</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="all">All orders</option></select></label>
     <button className="alt" disabled={ordersLoading} onClick={()=>loadOrders(true)}>Refresh</button>
    </div>
   </div>
   <div className="admin-scroll"><table><thead><tr><th>Order</th><th>Customer</th><th>Details</th><th>Total</th><th>Status</th></tr></thead><tbody>{orders.map(o=><tr key={o.id}>
    <td><a href={'#/invoice/'+o.id} target="_blank" rel="noopener" style={{color:'var(--pink)',fontWeight:700,textDecoration:'underline',cursor:'pointer'}}>{orderNo(o)}</a></td>
    <td>{o.customer_name}<br/><small>{o.phone}</small></td>
    <td><a href={'#/invoice/'+o.id} target="_blank" rel="noopener">View details</a></td><td>{yen(o.total)}</td>
    <td><select style={{borderColor:statusColor[o.status]}} value={o.status} onChange={async e=>{const r=await sb.from('orders').update({status:e.target.value}).eq('id',o.id);if(r.error)alert(r.error.message);else loadOrders(true)}}>{['Pending','Confirmed','Delivered','Cancelled'].map(s=><option key={s}>{s}</option>)}</select></td></tr>)}
    {!orders.length&&!ordersLoading&&<tr><td colSpan={5}>No orders found for this date range.</td></tr>}
   </tbody></table></div>
   <div style={{display:'flex',justifyContent:'center',padding:16}}>{ordersLoading?<small>Loading orders…</small>:ordersHasMore?<button className="alt" onClick={()=>loadOrders(false)}>Load more orders</button>:orders.length>0?<small style={{color:'var(--muted)'}}>No more orders in this date range.</small>:null}</div>
  </>}
 </div>}

function Invoice(){
 const id=location.hash.split('/')[2]
 const [o,setO]=useState(null),[err,setErr]=useState(''),[loading,setLoading]=useState(true)
 useEffect(()=>{
  sb.from('orders').select('*').eq('id',id).single().then(r=>{
   setLoading(false)
   if(r.error||!r.data){setErr('Could not load this order. You may need to be signed in as admin.');return}
   setO(r.data)
  })
 },[id])
 if(loading)return <div style={{padding:40,fontFamily:'Poppins,sans-serif'}}>Loading invoice...</div>
 if(err)return <div style={{padding:40,fontFamily:'Poppins,sans-serif'}}>{err}<br/><a href="#/admin">Go to admin login</a></div>
 const no=orderNo(o)
 const date=new Date(o.created_at).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})
 return <div style={{maxWidth:800,margin:'0 auto',padding:'36px 40px',fontFamily:"'Poppins',Arial,sans-serif",color:'#1a1a1a',background:'#fff'}}>
  <style>{'@media print{.no-print{display:none}} body{background:#fff}'}</style>
  <div className="no-print" style={{textAlign:'right',marginBottom:16}}>
   <button onClick={()=>window.print()}>Print / Save as PDF</button>
  </div>
  <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',borderBottom:'3px solid #1d3d10',paddingBottom:18,marginBottom:24}}>
   <div><img src={logo} alt="Sena Kade" width="56" style={{borderRadius:'50%'}}/>
    <h2 style={{margin:'8px 0 0',color:'#1d3d10'}}>Sena Kade</h2>
    <small style={{color:'#666',display:'block',lineHeight:1.6,marginTop:4}}>Shizuoka ken,<br/>Shizuoka shi,<br/>Aoi ku,<br/>Senagawa,<br/>1chome 32-30</small></div>
   <div style={{textAlign:'right'}}>
    <h1 style={{margin:0,letterSpacing:2,color:'#1d3d10'}}>INVOICE</h1>
    <div style={{marginTop:6,fontSize:14}}><b>Invoice No:</b> {no}</div>
    <div style={{fontSize:14}}><b>Date:</b> {date}</div>
    <div style={{fontSize:14}}><b>Status:</b> {o.status}</div><div style={{fontSize:14}}><b>Payment:</b> {paymentLabel(o.payment_method)}</div>
   </div>
  </div>
  <div style={{display:'flex',justifyContent:'space-between',marginBottom:24}}>
   <div><small style={{color:'#888',fontWeight:700}}>BILL TO</small>
    <div style={{fontSize:15,marginTop:4}}><b>{o.customer_name}</b><br/>{o.phone}<br/>{'〒'}{o.postal_code||'-'}&nbsp; {o.address||'-'}</div></div>
   <div style={{textAlign:'right'}}><small style={{color:'#888',fontWeight:700}}>DELIVERY</small>
    <div style={{fontSize:15,marginTop:4}}>{o.delivery_date||'-'}<br/>{o.delivery_time||'-'}</div></div>
  </div>
  <table style={{width:'100%',borderCollapse:'collapse',marginBottom:20}}>
   <thead><tr style={{background:'#1d3d10',color:'#fff'}}>
    <th style={{padding:'8px 10px',textAlign:'left'}}>#</th>
    <th style={{padding:'8px 10px',textAlign:'left'}}>Description</th>
    <th style={{padding:'8px 10px',textAlign:'right'}}>Qty</th>
    <th style={{padding:'8px 10px',textAlign:'right'}}>Unit Price</th>
    <th style={{padding:'8px 10px',textAlign:'right'}}>Tax</th>
    <th style={{padding:'8px 10px',textAlign:'right'}}>Amount</th>
   </tr></thead>
   <tbody>{o.items.map((i,n)=><tr key={n} style={{borderBottom:'1px solid #e5e5e5'}}>
    <td style={{padding:'8px 10px'}}>{n+1}</td>
    <td style={{padding:'8px 10px'}}>{i.name}</td>
    <td style={{padding:'8px 10px',textAlign:'right'}}>{i.qty}</td>
    <td style={{padding:'8px 10px',textAlign:'right'}}>{yen(i.price)}</td>
    <td style={{padding:'8px 10px',textAlign:'right'}}>{i.tax}%</td>
    <td style={{padding:'8px 10px',textAlign:'right'}}>{yen(i.price*i.qty)}</td>
   </tr>)}</tbody>
  </table>
  <div style={{display:'flex',justifyContent:'flex-end'}}>
   <table style={{minWidth:260}}><tbody>
    <tr><td style={{padding:'4px 10px'}}>Subtotal</td><td style={{padding:'4px 10px',textAlign:'right'}}>{yen(o.subtotal)}</td></tr>
    <tr><td style={{padding:'4px 10px'}}>Tax</td><td style={{padding:'4px 10px',textAlign:'right'}}>{yen(o.tax)}</td></tr>
    {o.cod_fee>0&&<tr><td style={{padding:"4px 10px"}}>COD fee</td><td style={{padding:"4px 10px",textAlign:"right"}}>{yen(o.cod_fee)}</td></tr>}
    <tr style={{borderTop:'2px solid #1d3d10',fontWeight:700,fontSize:17}}><td style={{padding:'8px 10px'}}>Total (JPY)</td><td style={{padding:'8px 10px',textAlign:'right'}}>{yen(o.total)}</td></tr>
   </tbody></table>
  </div>
  {o.order_note&&<div style={{marginBottom:20,padding:'10px 14px',background:'#f5faee',borderRadius:8,fontSize:13}}><b>Note:</b> {o.order_note}</div>}
  <div style={{marginTop:40,paddingTop:16,borderTop:'1px solid #e5e5e5',fontSize:12,color:'#888',textAlign:'center'}}>
   Thank you for shopping with Sena Kade. This is a computer-generated invoice.
  </div>
 </div>}

export default function App(){
 const [h,setH]=useState(location.hash);useEffect(()=>{const f=()=>setH(location.hash);addEventListener('hashchange',f);return()=>removeEventListener('hashchange',f)},[])
 if(h.startsWith('#/invoice/'))return <Invoice/>
 if(h.startsWith('#/admin'))return <Admin/>
 return <Site route={parseRoute(h)}/>}
