import 'server-only';

function config(accountId:string,token:string) {
 if(process.env.INSTAGRAM_PUBLISH_ENABLED!=='true') throw new Error('INSTAGRAM_PUBLISH_DISABLED');
 const version=process.env.META_GRAPH_API_VERSION;
 if(!version||!/^v\d+\.\d+$/.test(version)||!/^\d{5,30}$/.test(accountId)||!token) throw new Error('INSTAGRAM_NOT_CONFIGURED');
 return 'https://graph.facebook.com/'+version+'/';
}
async function post(url:string,token:string,params:Record<string,string>):Promise<string> {
 const response=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok) throw new Error('INSTAGRAM_REQUEST_REJECTED');
 const data=await response.json();
 if(typeof data.id!=='string'||!/^\d+$/.test(data.id)) throw new Error('INSTAGRAM_RESULT_UNCONFIRMED');
 return data.id;
}
export async function createInstagramImageContainer(accountId:string,token:string,imageUrl:string,caption:string) {
 const base=config(accountId,token);
 const image=new URL(imageUrl);
 const origin=process.env.INSTAGRAM_MEDIA_ORIGIN;
 if(!origin||image.protocol!=='https:'||image.origin!==origin||image.username||image.password||image.hash) throw new Error('INVALID_MEDIA_ORIGIN');
 if(caption.length>2200) throw new Error('INVALID_CAPTION');
 return post(base+accountId+'/media',token,{image_url:image.href,caption});
}
export async function getInstagramContainerStatus(accountId:string,token:string,containerId:string) {
 const base=config(accountId,token);
 if(!/^\d+$/.test(containerId)) throw new Error('INVALID_CONTAINER');
 const response=await fetch(base+containerId+'?fields=status_code',{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!response.ok) throw new Error('INSTAGRAM_STATUS_UNAVAILABLE');
 const data=await response.json();
 if(!['EXPIRED','ERROR','FINISHED','IN_PROGRESS','PUBLISHED'].includes(data.status_code)) throw new Error('INSTAGRAM_UNKNOWN_STATUS');
 return data.status_code as 'EXPIRED'|'ERROR'|'FINISHED'|'IN_PROGRESS'|'PUBLISHED';
}
export async function publishInstagramContainer(accountId:string,token:string,containerId:string) {
 const base=config(accountId,token);
 if(await getInstagramContainerStatus(accountId,token,containerId)!=='FINISHED') throw new Error('INSTAGRAM_CONTAINER_NOT_READY');
 return post(base+accountId+'/media_publish',token,{creation_id:containerId});
}
