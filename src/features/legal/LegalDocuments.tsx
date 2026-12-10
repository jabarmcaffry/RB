import type {ReactNode} from 'react';
import {isLocalMode} from '../../shared/runtime/app-mode';
import legalVersion from './legal-version.json';
type ContactProps={onContact?:()=>void};
function SupportLink({onContact}:ContactProps){return <a href={(isLocalMode()?'/local':'')+'/help'} onClick={event=>{if(onContact&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onContact();}}}>Help center</a>;}
function LegalSection({title,children}:{title:string;children:ReactNode}){return <section className="legal-section"><h3>{title}</h3>{children}</section>;}

export function TermsOfService({onContact}:ContactProps={}){
  return <article className="legal-document">
    <p className="legal-updated">Effective date: {legalVersion.date}</p>
    <p>These Terms govern your use of the Rebur website and its features, including guest browsing. “Rebur,” “we,” and “us” mean the operator of Rebur. The <a href={`${isLocalMode()?'/local':''}/guidelines`}>Community Guidelines</a> are part of these Terms. The <a href={`${isLocalMode()?'/local':''}/privacy`}>Privacy Policy</a> explains how we handle your information.</p>
    <LegalSection title="1. Eligibility and accounts">
      <p>To join the waitlist or use a Rebur account, you must be at least 13 and meet any higher minimum age required where you use Rebur. Enter your real birthday and verify your email. You can browse public content as a guest where account access is unavailable.</p>
      <p>You must be legally permitted to use Rebur and able to agree to these Terms. Where the law requires a parent or guardian’s permission, you must have it before using an account. If you agree to these Terms for another person or an organization, you must have authority to do so.</p>
      <p>Provide accurate registration information and keep it current. Get permission before creating an account for someone else. After changing your username, wait 14 days before changing it again. You can correct your birthday once from account settings after you have access. Use <SupportLink onContact={onContact}/> for further corrections or to ask us to review an age restriction.</p>
      <p>Keep your account and sign-in information secure. Buying or selling Rebur accounts is prohibited. Use <SupportLink onContact={onContact}/> promptly if you suspect unauthorized access. You are responsible for activity you authorize.</p>
      <p>Rebur may release a username after at least six months of inactivity. Signing in or using Rebur while signed in counts as activity, including browsing and interacting with content. We may also change or release a username after reviewing a trademark, impersonation, or other rights claim, including a claim involving a company name. A released username may become available to someone else.</p>
    </LegalSection>
    <LegalSection title="2. Beta access and invitations">
      <p>You can browse public content as a guest. Joining the waitlist reserves your username and lets you check your beta status after you verify your email. Posting, replying, and following require beta access. A waitlist spot does not guarantee approval or a date for access. Do not fake referrals, refer yourself, or use another account to bypass a restriction. We may invalidate referrals, revoke beta access, or ban accounts involved in fake referrals.</p>
    </LegalSection>
    <LegalSection title="3. Your content and our rights">
      <p>You keep ownership of the content you submit. You give Rebur a worldwide, non-exclusive, royalty-free license to host, copy, process, format, display, and distribute that content as needed to operate and protect Rebur. For example, we can resize images, prepare videos for playback, and show your content in a repost when your audience settings allow it. Service providers may do this work for us. You must have the rights and permissions to post the content and grant this license.</p>
      <p>Other people may view and share your content through Rebur’s features when its audience permits. That permission is limited to use within those features. For any other use, they need a separate right, permission, or lawful basis.</p>
      <p>The license ends when your content is deleted, subject to copies reasonably retained for backups, security, legal obligations, or disputes. Copies independently saved or shared by others may remain. If you send us suggestions about Rebur, we may use them to improve it without paying for the suggestion.</p>
    </LegalSection>
    <LegalSection title="4. Responsible use">
      <p>Follow applicable law and the Community Guidelines. You are responsible for how you use Rebur and what you post. Do not threaten or harass people, exploit children, share intimate imagery without consent, impersonate others, spread malware, phish for credentials, or manipulate engagement. Pornography, sexualized nudity, and sexual solicitation are prohibited. Any narrow public-interest exception described in the Community Guidelines requires Rebur’s prior approval.</p>
      <p>Use Rebur through the interfaces we provide. Unauthorized access, disruption, scraping, automated account creation or posting, and collection or sale of other users’ data are prohibited. Respect audience settings. Bypassing access limits, abusing reporting tools, and evading enforcement are prohibited.</p>
      <p>Rebur and its licensors retain their rights in the software, branding, and original materials. These Terms give you limited permission to use the software to access Rebur. Copying, redistributing, or reverse-engineering it requires permission where applicable law or a separate license does not already allow it. Use of our branding requires permission unless otherwise allowed by law.</p>
    </LegalSection>
    <LegalSection title="5. Publication and moderation">
      <p>Public profiles and eligible public posts may be indexed by search engines by default. You can turn this off in Privacy &amp; safety settings. Audience controls limit access within Rebur, but people who can view public content may still make copies, and search engines may retain links or copies after you opt out or remove content. We may review, hold, label, limit distribution, remove content, or restrict or end accounts to enforce these rules, protect people, or comply with law. We may preserve or disclose records when legally required or reasonably necessary to address serious safety or security risks.</p>
      <p>We may use automated tools, user reports, and human review to find and address violations. Content may be reviewed before or after publication. A post can remain available while its eligibility for feeds or recommendations is limited. Publication does not mean Rebur endorses a post. Use <SupportLink onContact={onContact}/> to challenge a decision and explain why you believe it should change.</p>
    </LegalSection>
    <LegalSection title="6. Copyright and other rights complaints">
      <p>Use <SupportLink onContact={onContact}/> to report copyright, trademark, or impersonation violations, even as a guest. For a trademark complaint, identify the mark, explain your authority and why the use is misleading, and provide links to the material. For copyright, identify the work and the material at issue, give its location, your contact information and signature, and state your good-faith belief that the use is unauthorized. Confirm that the notice is accurate and that, under penalty of perjury, you are authorized to act. Rebur may remove infringing material and terminate repeat infringers in appropriate circumstances.</p>
      <p>If you believe your content was removed by mistake, contact support with its original location and an explanation. For a formal U.S. copyright counter-notice, include your name, address, phone number, and signature. State under penalty of perjury that you believe the removal was a mistake or misidentification. Consent to the federal court in your district, or a district where Rebur may be found if your address is outside the U.S., and agree to accept service from the claimant or their agent. We may share the notice with the other party as the process requires. Knowingly false statements can carry legal consequences.</p>
    </LegalSection>
    <LegalSection title="7. Changes and ending use">
      <p>You may stop using Rebur or request account deletion through support at any time. We may change, suspend, or discontinue features or availability. We will update the effective date when these Terms or policies change, give notice of material changes, and ask you to accept updated Terms where required. Rights and obligations that must continue after account closure, including those relating to retained records and disputes, still apply.</p>
    </LegalSection>
    <LegalSection title="8. Service availability and liability">
      <p>To the extent permitted by law, Rebur is provided “as is” and “as available,” without guarantees of uninterrupted availability, accuracy, or fitness for a particular purpose. User content reflects its authors’ views and is not professional advice. Outside sites and services have their own terms and privacy practices.</p>
      <p>To the extent permitted by law, Rebur is not liable for indirect, incidental, consequential, or punitive losses, including lost profits or data. These limitations do not exclude fraud, intentional misconduct, liability that cannot lawfully be limited, or mandatory consumer protections.</p>
    </LegalSection>
    <LegalSection title="9. General and contact">
      <p>You can use <SupportLink onContact={onContact}/> for account, legal, or other concerns. Any right you have under applicable law to bring a claim, contact a regulator, or use another dispute process remains available. These Terms do not waive privacy or communications protections that cannot lawfully be waived, or replace separate consent required by law. If a provision cannot be enforced, the rest still applies. A delay in enforcing a rule does not waive it. Automated account emails come from a no-reply address.</p>
    </LegalSection>
  </article>;
}

export function PrivacyPolicy({onContact}:ContactProps={}){
  return <article className="legal-document">
    <p className="legal-updated">Last updated: {legalVersion.date}</p>
    <p>This Policy explains how Rebur handles personal information. For questions or requests, use <SupportLink onContact={onContact}/>, available without signing in.</p>
    <LegalSection title="1. Information we collect">
      <p>We collect information you give us when you register, set up a profile, use a feature, or contact us. This includes your name, username, email, birthday, protected sign-in credentials, verification details, profile photos, posts, replies, uploads, preferences, and reports and support messages. Uploads may be stored, processed, and reviewed before publication and may contain embedded metadata. Your birthday stays private and is used for eligibility and age-based settings.</p>
      <p>As you use Rebur, we may receive IP addresses, browser, device, session, cookie, and service-log information. Signed-in activity can include follows, likes, dislikes, saves, reposts, searches, content views, reading or viewing time, and related interests inferred for recommendations. Network information may be used to estimate your region for account or feature availability. We can also receive information from other people, such as mentions, follows, or reports about you.</p>
      <p>Beta records include registration status, invitations, referrals, and device and network signals used to detect abuse. Browser storage may keep preferences, drafts, and pending submissions on your device. If you enable push notifications, we store the subscription information needed to send them. Reports and support requests may include contact details, signatures, statements, and the material or locations you identify.</p>
    </LegalSection>
    <LegalSection title="2. How we use it">
      <p>We use this information to run Rebur, show search results and recommendations, manage beta access and referrals, measure use, improve features, prevent abuse, and meet legal obligations. We send messages needed for account access and security, as well as activity alerts you enable. Safety review may use automated tools and authorized human reviewers.</p>
      <p>Where required, we process information to provide the account and features you request, pursue legitimate interests such as security and service improvement subject to your rights, meet legal obligations, or act on your consent where required.</p>
      <p>We receive and store content and support messages you submit. Authorized personnel and providers may process them to deliver and protect the service, handle requests, and meet legal obligations, subject to applicable communications protections. Rebur does not use third-party session-replay recording or advertising pixels.</p>
    </LegalSection>
    <LegalSection title="3. Who can see it and when we share it">
      <p>Basic profile details may be visible even when access to posts is limited. Post audiences control who can view posts within Rebur. Friends posts are for people who follow each other. Private posts are for the author, with access for authorized safety, support, or legal purposes as needed. Interactions such as replies and reposts can be visible to their audiences. Creators receive summary engagement statistics, which can include search terms that led to their posts.</p>
      <p>Anyone may view or share content you make public, including people without a Rebur account. Public profile pages and eligible public posts are set to be discoverable by search engines by default. Turn off “Allow search engines to show public posts” in Privacy &amp; safety settings to ask search engines not to index those pages. Search engines choose whether to honor that request and may retain links or copies; changes can take time to appear. When you follow an outside link, the destination handles your information under its own policies.</p>
      <p>We share information with third-party providers as needed for hosting, storage, communications, security, moderation, and service improvement. Providers may process submitted content and service records for those functions. We may preserve or disclose information to comply with law or legal process, enforce our rules, or protect people and Rebur, only as permitted by applicable law. Requests from authorities must meet applicable legal requirements. Information may also be disclosed as part of a business transfer subject to applicable privacy protections.</p>
      <p>We do not disclose information linking you to specific videos for third-party advertising. If a disclosure of identifiable viewing information requires separate consent, we will ask for it separately and provide a way to withdraw it. Accepting our Terms or reading this Policy does not provide that separate consent.</p>
    </LegalSection>
    <LegalSection title="4. Your choices and rights">
      <p>Use settings to manage your profile, audience, and optional notifications, download available account data, or clear recommendation activity. You can also block accounts, mute words, or remove your own posts and replies. When you turn off the Personalized For You feed, Rebur stops using your activity to infer interests for that feed. You can separately turn off optional activity analytics. Account security and requested features, such as your follows and saves, still operate.</p>
      <p>Cookies and browser storage support sign-in, preferences, drafts, security, and referrals. Disabling or clearing them may affect these features or remove locally saved drafts. You can manage notification permissions through Rebur, your browser, or your device. Where optional tracking requires consent, it must remain off until you choose to enable it.</p>
      <p>Depending on applicable law, you may request access, correction, deletion, portability, restriction of processing, or object to processing. Choose Privacy or deletion request in <SupportLink onContact={onContact}/> to exercise your rights or appeal a denied request. We may verify identity and apply lawful exceptions. We respond within applicable deadlines and do not discriminate against you for exercising your rights.</p>
    </LegalSection>
    <LegalSection title="5. California and other U.S. states">
      <p>Where applicable, the California Consumer Privacy Act, as amended by the California Privacy Rights Act (CCPA/CPRA), and other state laws provide rights to know, access, correct, delete, or obtain a copy of personal information, and to opt out of its sale, sharing for cross-context behavioral advertising, or certain targeted advertising and profiling. California residents may also have the right to limit certain uses of sensitive personal information. The categories, sources, purposes, and recipients of information are described above. Where permitted, an authorized agent can submit a request through <SupportLink onContact={onContact}/>. We may verify the agent’s authority.</p>
      <p>Rebur does not sell personal information or share it for cross-context behavioral advertising. Global Privacy Control is an opt-out signal for those uses. Rebur does not change its practices in response to the separate Do Not Track signal. We do not permit third parties to collect information through Rebur about your activity across unrelated websites for their own tracking purposes.</p>
    </LegalSection>
    <LegalSection title="6. GDPR and international transfers">
      <p>Where the General Data Protection Regulation (GDPR) or similar European privacy law applies, you have the applicable rights described above. You can also object to processing based on legitimate interests, withdraw consent where we rely on it, or complain to your local data protection authority.</p>
      <p>Information may be processed in the United States or other countries where providers operate. Where the law requires safeguards, transfers must use an applicable legal mechanism. Use <SupportLink onContact={onContact}/> to ask about safeguards that apply to your information.</p>
    </LegalSection>
    <LegalSection title="7. Retention and security"><p>How long we keep information depends on the type of information and why we need it. After a deletion request, we may keep limited records for backups, security, abuse prevention, disputes, or legal obligations. People who independently copied or shared public material may still have copies. We use safeguards appropriate to the information, but no system can guarantee absolute security.</p></LegalSection>
    <LegalSection title="8. Children and teens">
      <p>Rebur is a general-audience service. We do not knowingly create accounts for children under 13. If we learn that an account belongs to someone below the applicable minimum age, we may restrict it and handle the information as required by law. Use <SupportLink onContact={onContact}/> to report a suspected underage account or ask us to review an age restriction.</p>
      <p>Age-related feature restrictions apply where required by applicable law. Where a teen can authorize optional activity processing, we ask for separate, informed choices that can be withdrawn in settings. Declining does not prevent ordinary browsing or posting. A teen’s own permission does not replace verified parental permission where that is required. Some features may remain unavailable while their eligibility cannot be confirmed.</p>
      <p>If you are under 18 and live in California, you can remove content you posted from its menu or request removal through <SupportLink onContact={onContact}/> by identifying the content and where it appears. Removal may leave copies shared by other people or records we are required to keep.</p>
    </LegalSection>
    <LegalSection title="9. Updates and contact"><p>We may update this Policy and its effective date, provide notice of material changes, and obtain consent when required by law. Contact Rebur through <SupportLink onContact={onContact}/> for privacy questions.</p></LegalSection>
  </article>;
}

export function CommunityGuidelines({onContact}:ContactProps={}){
  return <article className="community-guide">
    <div className="community-guide-intro">
      <h3>What belongs on Rebur</h3>
      <p>Ask a question, share something you learned firsthand, or add context someone else missed. These guidelines apply wherever you participate, including posts, replies, reposts, links, and profiles.</p>
    </div>

    <section>
      <h3>Share what you know</h3>
      <p>Tell people what you saw or tried yourself. If you’re sharing breaking news or practical advice, give readers a source when you can and say when something is uncertain.</p>
      <ul>
        <li><strong>Give credit and disclose relationships.</strong> Share material you have permission or a right to use. Say when you were paid, got a free product, or could earn money from a link.</li>
        <li><strong>Label realistic AI or altered media.</strong> If someone could mistake it for a real event, use the AI-assisted label on a post or disclose the edit in your text.</li>
        <li><strong>Keep people from being misled.</strong> Fake evidence, impersonation, and false claims that could cause serious harm are prohibited. Examples include fake voting instructions or a fabricated emergency alert.</li>
      </ul>
    </section>

    <section>
      <h3>Make room for disagreement</h3>
      <p>Challenge a claim or ask for evidence. Threats, bullying, stalking, sexual harassment, and sending people to pile on are prohibited.</p>
      <ul>
        <li><strong>Keep hate out of the conversation.</strong> You can discuss or criticize ideas and public conduct. Attacks based on race, religion, disability, sex, gender identity, sexual orientation, or similar personal characteristics cross the line.</li>
        <li><strong>Respect people’s privacy.</strong> Check screenshots for home addresses, private contact details, credentials, and financial information before posting. Pay particular attention to the safety of children and vulnerable people.</li>
      </ul>
    </section>

    <section>
      <h3>Handle sensitive material with care</h3>
      <ul>
        <li><strong>Sexual content and nudity.</strong> Pornography, sexual acts, fetish content, sexual solicitation, and sexualized nudity are prohibited. Nudity is generally prohibited. Rebur reviews rare nonsexual public-interest exceptions before publication. Approved posts may appear in relevant Rebur searches. They stay out of For You and Surprise Me, and Rebur asks external search engines to keep them out of results.</li>
        <li><strong>Protect children and respect consent.</strong> Sexual content involving minors, grooming, child exploitation, voyeurism, and intimate images shared without consent are prohibited, including AI-generated or altered versions. Report suspected child sexual abuse material without saving or sharing it.</li>
        <li><strong>Discuss harm safely.</strong> You can talk about recovery or share prevention resources. Promoting or giving instructions for suicide, self-harm, eating disorders, violence, or dangerous challenges is prohibited. Rebur may restrict graphic footage even when it shows a real event. Recruiting for violent groups or facilitating terrorism, trafficking, or serious crime is prohibited.</li>
      </ul>
    </section>

    <section>
      <h3>Keep participation genuine</h3>
      <ul>
        <li><strong>Use real referrals and interactions.</strong> Invite people who want to join. Creating another account to refer yourself, buying likes, spamming, and coordinating fake engagement are prohibited. Fake referrals can make an invitation ineligible, affect beta access, and may get your account banned.</li>
        <li><strong>Keep scams and unsafe sales off Rebur.</strong> Phishing, extortion, and malware are prohibited. The same applies to arranging sales of illegal drugs, firearms, or explosives, directing people to illegal gambling, or encouraging minors to access gambling or age-restricted products.</li>
      </ul>
    </section>

    <section>
      <h3>Report a problem or ask for a review</h3>
      <ul>
        <li><strong>Use Report or <SupportLink onContact={onContact}/>.</strong> Include the post or profile and what happened. You can also report suspected underage accounts through support. Use reports for genuine concerns.</li>
        <li><strong>Request intimate-image removal.</strong> You or an authorized representative can choose Intimate-image removal in support, even as a guest. Provide the location of the image or video and follow the form’s instructions. This also covers digital forgeries. Use the link or location without re-uploading the material.</li>
        <li><strong>Ask us to reconsider.</strong> We may remove posts, limit where they appear, restrict features, or suspend or ban accounts. If you think we made a mistake, tell support which decision you’re appealing and why. Using another account, a repost, or a link to get around a decision can lead to further action.</li>
      </ul>
    </section>
    <p className="community-guide-updated">Updated {legalVersion.date}</p>
  </article>;
}
