import type { PreviewStorageSnapshot } from './PreviewStorageBroker';

export type PreviewNavigation =
	| { readonly kind: 'fragment'; readonly hash: string }
	| { readonly kind: 'document'; readonly path: string }
	| { readonly kind: 'external'; readonly url: string }
	| {
			readonly kind: 'download';
			readonly url: string;
			readonly filename?: string;
	  }
	| { readonly kind: 'blocked' };

export function classifyPreviewNavigation(
	href: string,
	download?: string | null,
): PreviewNavigation {
	if (typeof href !== 'string' || href.length === 0) return { kind: 'blocked' };
	if (href.startsWith('#')) return { kind: 'fragment', hash: href };
	if (/^https?:\/\//iu.test(href)) {
		if (typeof download === 'string')
			return { kind: 'download', url: href, filename: download };
		return { kind: 'external', url: href };
	}
	if (
		/^(?:javascript|data|file|blob|terminay):/iu.test(href) ||
		href.startsWith('/') ||
		href.includes('..')
	)
		return { kind: 'blocked' };
	if (/\.mdx?(?:[?#]|$)/iu.test(href)) {
		const path = href.replace(/[?#].*$/u, '');
		if (path.length === 0 || path.startsWith('.') || path.includes('..'))
			return { kind: 'blocked' };
		return { kind: 'document', path };
	}
	return { kind: 'blocked' };
}

/** JSON that is safe inside an inline <script>: `<` is escaped so a value
 * can never close the element or open a comment, and line separators are
 * escaped for older script parsers. */
function inlineScriptJson(value: unknown): string {
	return JSON.stringify(value)
		.replaceAll('<', '\\u003c')
		.replaceAll('\u2028', '\\u2028')
		.replaceAll('\u2029', '\\u2029');
}

/** The guest mints its own blob URLs from the compiled bundle and asset blobs.
 * A blob URL minted by the host belongs to the host's origin, and a Desktop
 * host served from `file://` hands the opaque sandbox a `blob:file:` URL that
 * Chromium refuses to load as a local resource. */
export function previewGuestDocument(
	runtimeId: string,
	bundleSource: string,
	storage: PreviewStorageSnapshot,
	resourceToken?: string,
): string {
	const id = inlineScriptJson(runtimeId);
	const bundle = inlineScriptJson(bundleSource);
	const snapshot = inlineScriptJson(storage);
	return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; connect-src https: http:; img-src https: http: data: blob:; style-src 'unsafe-inline' https: http:; font-src https: http: data:; media-src https: http: blob:"><body><div id="root"></div><script>
const id=${id};
const send=(kind,value={})=>parent.postMessage({version:1,kind,runtimeId:id,...value},'*');
const state=${snapshot};
const values=Object.assign(Object.create(null),state.entries);
const persist=()=>send('storage',{entries:values,cookie:state.cookie});
const store={
  getItem:k=>Object.prototype.hasOwnProperty.call(values,String(k))?values[String(k)]:null,
  setItem:(k,v)=>{values[String(k)]=String(v);persist()},
  removeItem:k=>{delete values[String(k)];persist()},
  clear:()=>{for (const key of Object.keys(values)) delete values[key];persist()},
  key:i=>Object.keys(values)[i]??null,
  get length(){return Object.keys(values).length}
};
Object.defineProperty(window,'localStorage',{configurable:false,value:store});
Object.defineProperty(window,'sessionStorage',{configurable:false,value:store});
Object.defineProperty(document,'cookie',{get:()=>state.cookie,set:(value)=>{state.cookie=String(value).slice(0,4096);persist()}});
window.open=function(){return null};
window.alert=function(){};
window.confirm=function(){return false};
window.prompt=function(){return null};
if (navigator.permissions) navigator.permissions.query=async()=>({state:'denied',onchange:null});
document.addEventListener('click',(event)=>{
  const link=event.target&&event.target.closest?event.target.closest('a[href]'):null;
  if (!link) return;
  const href=link.getAttribute('href')||'';
  if (href.startsWith('#')) return;
  event.preventDefault();
  if (/^https?:\\/\\//i.test(href)) {
    if (link.hasAttribute('download')) send('download',{url:href,filename:link.getAttribute('download')||undefined});
    else send('open-external',{url:href});
    return;
  }
  if (href.startsWith('/') || href.includes('..') || /^(javascript|data|file|blob):/i.test(href)) return;
  if (/\\.mdx?(?:[?#]|$)/i.test(href)) send('open-document',{path:href.replace(/[?#].*$/,'')});
},true);
document.addEventListener('submit',(event)=>{
  if (event.defaultPrevented) return;
  event.preventDefault();
},true);
window.addEventListener('beforeunload',(event)=>{event.preventDefault();event.returnValue='';});
const frame=document.createElement('iframe');
frame.addEventListener('load',()=>{try{frame.contentWindow.location.replace('about:blank')}catch{}});
{
  function startBundle(source) {
    send('ready');
    const script=document.createElement('script');
    script.src=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
    script.type='text/javascript';
    script.onload=()=>URL.revokeObjectURL(script.src);
    script.onerror=()=>{URL.revokeObjectURL(script.src);send('diagnostic',{message:'Preview bundle failed to load.'});};
    document.body.append(script);
    new ResizeObserver(()=>send('resize',{height:document.documentElement.scrollHeight||0})).observe(document.documentElement);
  }
  function fontDataUrl(blob) {
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  const bundleSource=${bundle};
  const token=${inlineScriptJson(resourceToken ?? null)};
  if (token===null) startBundle(bundleSource);
  else {
    const channel=new MessageChannel();
    const reportResourceFailure=()=>send('diagnostic',{message:'Preview resources failed to load.'});
    channel.port1.onmessageerror=()=>{
      channel.port1.close();
      reportResourceFailure();
    };
    channel.port1.onmessage=async ({data:resources})=>{
      channel.port1.close();
      const objectUrls=[];
      let source=bundleSource;
      try {
        for (const {resourceId,blob} of resources) {
          let url;
          if (blob.type.startsWith('font/')) url=await fontDataUrl(blob);
          else {
            url=URL.createObjectURL(blob);
            objectUrls.push(url);
          }
          source=source.replaceAll('__terminay_resource_'+resourceId+'__',()=>url);
        }
        startBundle(source);
      } catch {
        for (const url of objectUrls) URL.revokeObjectURL(url);
        reportResourceFailure();
      }
    };
    parent.postMessage({version:1,kind:'resources',runtimeId:id,token},'*',[channel.port2]);
  }
}
</script>`;
}
