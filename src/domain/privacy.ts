export type PrivacyState={
  noticeVersion:string;locationKnown:boolean;ageKnown:boolean;requiresConsent:boolean;
  personalizationRestricted:boolean;analyticsRestricted:boolean;activityRestricted:boolean;autoplayRestricted:boolean;
  personalizationReason:'parent_required'|'location_unknown'|'consent_required'|null;analyticsAllowed:boolean;
};
