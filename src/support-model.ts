export const supportCategories=[['help','Using Rebur'],['account','Account access'],['privacy','Privacy or deletion request'],['legal','Terms or legal question'],['safety','Safety concern'],['intimate_image','Intimate-image removal'],['other','Something else']] as const;
export type SupportMessage={id:string;sender:'user'|'admin';body:string;createdAt:string};
export type RemovalNotice={location:string;contact:string;signature:string;goodFaith:boolean;authorized:boolean};
export type SupportTicket={id:string;subject:string;category:string;status:'open'|'waiting'|'closed';createdAt:string;updatedAt:string;messages:SupportMessage[];username?:string;localOwner?:string;removalNotice?:RemovalNotice;responseDueAt?:string};

export function validLocalSupportTickets(value:unknown):value is SupportTicket[]{
  const date=(item:unknown)=>typeof item==='string'&&Number.isFinite(Date.parse(item));
  return Array.isArray(value)&&value.every(ticket=>ticket&&typeof ticket.id==='string'&&typeof ticket.localOwner==='string'&&
    typeof ticket.subject==='string'&&ticket.subject.length>0&&ticket.subject.length<=120&&supportCategories.some(([id])=>id===ticket.category)&&
    ['open','waiting','closed'].includes(ticket.status)&&date(ticket.createdAt)&&date(ticket.updatedAt)&&Array.isArray(ticket.messages)&&
    ticket.messages.every((message:SupportMessage)=>message&&typeof message.id==='string'&&['user','admin'].includes(message.sender)&&typeof message.body==='string'&&message.body.length>0&&message.body.length<=4000&&date(message.createdAt)));
}
