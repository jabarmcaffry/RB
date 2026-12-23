export function assertResendConfigured(){
  if(!process.env.RESEND_API_KEY||!process.env.EMAIL_FROM)throw Object.assign(new Error('Resend email delivery is not configured'),{status:503,code:'email_unavailable'});
}
// Mail apps that support it follow these; others keep their own light or dark rendering.
const EMAIL_STYLE='<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><style>.rb-mail{background:#ffffff;color:#171717;padding:20px;font-family:Arial,Helvetica,sans-serif}.rb-mail a{color:#1565c0}@media (prefers-color-scheme:dark){.rb-mail{background:#0f0f0f;color:#e8e8e8}.rb-mail a{color:#6cb4ff}}</style>';
const themedEmail=html=>html&&`${EMAIL_STYLE}<div class="rb-mail">${html}</div>`;

export async function sendResendEmail(to,subject,text,html,from=process.env.EMAIL_FROM){
  if(!process.env.RESEND_API_KEY||!from)throw Object.assign(new Error('Resend email delivery is not configured'),{status:503,code:'email_unavailable'});
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:`Bearer ${process.env.RESEND_API_KEY}`,'content-type':'application/json'},body:JSON.stringify({from,to:[to],subject,text,html:themedEmail(html)}),signal:AbortSignal.timeout(12_000)});
  if(!response.ok)throw Object.assign(new Error('Email delivery failed'),{status:503,code:'email_delivery_failed'});
}
