import {assertResendConfigured,sendEmail} from '../../infrastructure/email.mjs';
import {automatedEmailNotice} from '../support/contact.mjs';
export function assertEmailDeliveryConfigured(){assertResendConfigured();}
export function sendTransactionalEmail(to,subject,text,html){
  assertEmailDeliveryConfigured();
  const notice=automatedEmailNotice();
  return sendEmail(to,subject,text+notice.text,html+notice.html);
}
