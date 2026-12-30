import React from "react";
import { businessName, Contacts, LegalPage } from "../components/legal-page";

// Says only what the app does with personal data (the table in ISS-0087). A change in what is collected, where it is
// sent or what is kept changes this page.
const Privacy = () => (
	<LegalPage title="Privacy policy" updated="30 December 2026">
		<p>
			{businessName} holds your personal data and decides how it is used. This
			page says what we collect, why, who else gets it and what you can ask us
			to do.
		</p>

		<h3>What we collect, and why</h3>
		<p>We need these to do what you ask of us under our agreement with you:</p>
		<ul>
			<li>
				Your name, e-mail address, telephone number and password, to open and
				run your account. The password is stored only in a scrambled form.
			</li>
			<li>
				Your Bank Verification Number (BVN) and date of birth, to check who you
				are and to get you an account number for funding your wallet. We do not
				keep the date of birth.
			</li>
			<li>
				The telephone, meter or smartcard numbers you buy for, and your purchase
				and wallet records, to deliver what you buy and keep your balance right.
			</li>
			<li>
				Your bank name, account number and account name, if you turn airtime
				into cash, to pay you.
			</li>
			<li>
				Your business name and state of residence, if you ask to become a
				reseller.
			</li>
		</ul>
		<p>We also keep:</p>
		<ul>
			<li>
				Details of your device and your IP address with your activity and
				transactions, because we have a legitimate interest in keeping accounts
				safe and looking into fraud.
			</li>
			<li>
				A profile picture, if you choose to add one. You can remove it at any
				time.
			</li>
			<li>What you write to us, to answer you.</li>
		</ul>

		<h3>A check made automatically</h3>
		<p>
			When you sign up, our payment partner Monnify compares your BVN with your
			name, date of birth and telephone number. If they do not match, the
			sign-up is refused automatically. You can ask us to have a person look at
			it.
		</p>

		<h3>Who else gets your data</h3>
		<ul>
			<li>
				Monnify, to check your identity and create your account number for
				funding.
			</li>
			<li>
				The payment company you pay with (Paystack, Monnify or Flutterwave):
				your name, e-mail address, telephone number and the amount. You type
				card details into its own window; we do not receive your card number.
			</li>
			<li>
				The suppliers that deliver your purchases: the number you are buying
				for.
			</li>
			<li>
				Companies that run parts of the service for us: Cloudinary keeps profile
				pictures, Google sends our e-mail, and others host the app and its
				database. Some may keep data outside Nigeria.
			</li>
			<li>
				Our staff: administrators see account and transaction data, and others
				see what their work needs.
			</li>
			<li>
				Other customers: the person whose referral code you sign up with sees
				your name, and so does someone who enters your wallet ID to send you
				money.
			</li>
			<li>Public authorities, when the law requires it.</li>
		</ul>

		<h3>How long it is kept</h3>
		<p>
			We keep your account data while your account is open. When an account is
			deleted, the account and its wallet are removed. Records of its
			transactions stay, without your name. A copy of the account details,
			including your BVN but not your password, stays in our activity records.
		</p>

		<h3>In your browser</h3>
		<p>
			We set no cookies and use no advertising or tracking tools. Your browser
			stores your sign-in token and any purchase that has not finished. Payment
			companies run their own windows under their own privacy policies.
		</p>

		<h3>Your rights</h3>
		<p>
			Under the Nigeria Data Protection Act 2023 you can ask us to show you the
			data we hold about you and give you a copy, to correct it, to delete it,
			to limit or stop some uses of it, and to give it to you in a form you can
			take elsewhere. Where you gave consent, you can withdraw it. If our answer
			does not satisfy you, you can complain to the{" "}
			<a href="https://ndpc.gov.ng" target="_blank" rel="noreferrer">
				Nigeria Data Protection Commission
			</a>
			.
		</p>

		<h3>Children</h3>
		<p>
			A child’s data may be used only with the consent of a parent or guardian.
			If you are under 18, do not sign up without it.
		</p>

		<h3>If something goes wrong</h3>
		<p>
			If a breach is likely to put you at high risk, we will tell you without
			delay, and we report breaches to the Commission as the law requires.
		</p>

		<h3>Contact us</h3>
		<Contacts />
		<p>We will show any change to this policy on this page, with its date.</p>
	</LegalPage>
);

export default Privacy;
