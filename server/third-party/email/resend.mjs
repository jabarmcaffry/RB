export function assertResendConfigured(){
  if(!process.env.RESEND_API_KEY||!process.env.EMAIL_FROM)throw Object.assign(new Error('Resend email delivery is not configured'),{status:503,code:'email_unavailable'});
}
export async function sendResendEmail(to,subject,text,html,from=process.env.EMAIL_FROM){
  if(!process.env.RESEND_API_KEY||!from)throw Object.assign(new Error('Resend email delivery is not configured'),{status:503,code:'email_unavailable'});
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:`Bearer ${process.env.RESEND_API_KEY}`,'content-type':'application/json'},body:JSON.stringify({from,to:[to],subject,text,html}),signal:AbortSignal.timeout(12_000)});
  if(!response.ok)throw Object.assign(new Error('Email delivery failed'),{status:503,code:'email_delivery_failed'});
}
