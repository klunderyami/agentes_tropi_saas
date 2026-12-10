import 'server-only';

export async function publishFacebookText(pageId:string,accessToken:string,message:string):Promise<string> {
  if(process.env.FACEBOOK_PUBLISH_ENABLED!=='true') throw new Error('FACEBOOK_PUBLISH_DISABLED');
  const version=process.env.META_GRAPH_API_VERSION;
  if(!version||!/^v\d+\.\d+$/.test(version)||!/^\d{5,30}$/.test(pageId)||!accessToken) throw new Error('FACEBOOK_NOT_CONFIGURED');
  const content=message.trim();
  if(!content||content.length>10000) throw new Error('INVALID_PUBLICATION');
  const response=await fetch('https://graph.facebook.com/'+version+'/'+pageId+'/feed',{
    method:'POST',
    headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({message:content}),
    cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)
  });
  if(!response.ok) throw new Error('FACEBOOK_PUBLICATION_REJECTED');
  const result=await response.json();
  if(typeof result.id!=='string'||!/^\d+(?:_\d+)?$/.test(result.id)) throw new Error('FACEBOOK_PUBLICATION_UNCONFIRMED');
  return result.id;
}
