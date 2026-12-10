import {checkBirthday} from '../account/birthday.mjs';
import {accountLocation} from './region-policy.mjs';

export const privacyConsentVersion='2026-11-24';
export function privacyRequirements(location=accountLocation(),now=new Date()){
  const known=location.status==='resolved';
  const california=!known||location.region==='US-CA';
  return {
    locationKnown:known,
    minorConsentRequired:!known||location.region==='US-NY',
    minorPersonalizationProhibited:california,
    // No autoplay restriction is enabled for a law with a future start date.
    minorAutoplayProhibited:false,
  };
}
export function privacyState(account,choices=account.privacy_choices||{},requirements=privacyRequirements(),now=new Date()){
  if(typeof choices==='string')choices=JSON.parse(choices);
  const birthday=account.birth_date;
  const minor=checkBirthday(birthday,now,18)!=='eligible';
  const under16=checkBirthday(birthday,now,16)!=='eligible';
  const ageKnown=checkBirthday(birthday,now)!=='invalid';
  const choice=purpose=>choices[purpose];
  const agreed=purpose=>choice(purpose)?.granted===true&&choice(purpose)?.noticeVersion===privacyConsentVersion;
  const requiresConsent=minor&&requirements.minorConsentRequired;
  const personalizationRestricted=minor&&requirements.minorPersonalizationProhibited||requiresConsent&&!agreed('personalization');
  const analyticsRestricted=choice('analytics')?.granted===false||requiresConsent&&!agreed('analytics');
  return {
    noticeVersion:privacyConsentVersion,locationKnown:requirements.locationKnown,ageKnown,requiresConsent,
    personalizationRestricted,analyticsRestricted,activityRestricted:personalizationRestricted&&analyticsRestricted,
    autoplayRestricted:under16&&requirements.minorAutoplayProhibited,
    personalizationReason:minor&&requirements.minorPersonalizationProhibited?(requirements.locationKnown?'parent_required':'location_unknown'):requiresConsent&&!agreed('personalization')?'consent_required':null,
    analyticsAllowed:!analyticsRestricted,
  };
}
