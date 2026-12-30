import React from "react";
import { Link } from "@/client/lib/router";
import { businessName, Contacts, LegalPage } from "../components/legal-page";

// Says only what the app does (ISS-0087). A change in how purchases, refunds or accounts behave changes this page.
const Terms = () => (
	<LegalPage title="Terms and conditions" updated="30 December 2026">
		<p>
			These terms are the agreement between you and {businessName} when you use
			this service. By creating an account or using one, you accept them. Our{" "}
			<Link to="/privacy">privacy policy</Link> says what we do with your data.
		</p>

		<h3>The service</h3>
		<p>
			You can buy airtime, data, TV subscriptions, electricity, examination PINs
			and related services, and keep a wallet to pay for them.
		</p>

		<h3>Your account</h3>
		<ul>
			<li>Give information that is true and yours.</li>
			<li>
				If you are under 18, use the service only with the consent of a parent
				or guardian.
			</li>
			<li>
				Keep your password, wallet PIN and API keys secret. Tell us at once if
				somebody else may know them.
			</li>
			<li>You are signed out after 10 minutes without activity.</li>
		</ul>

		<h3>Your wallet and payments</h3>
		<p>
			You add money in the ways the wallet page offers. The price of a purchase
			is shown before you buy; resellers and agents may have different prices.
			Some payments are held until we have checked them.
		</p>

		<h3>Purchases and refunds</h3>
		<ul>
			<li>
				What you buy goes to the telephone, meter or smartcard number you give.
				Check it before you pay.
			</li>
			<li>
				If the supplier refuses a purchase, the money goes back to your wallet.
			</li>
			<li>
				If the supplier does not answer, the purchase stays “pending” and the
				money stays charged until it is confirmed or refunded.
			</li>
			<li>If something looks wrong, contact us.</li>
		</ul>

		<h3>What is not allowed</h3>
		<p>
			Do not use the service for anything unlawful, use another person’s money,
			card or account without permission, or try to break or overload it.
		</p>

		<h3>Suspending an account</h3>
		<p>
			We may suspend an account when we suspect fraud or these terms are broken.
			A suspended account can still sign in and see its records.
		</p>

		<h3>Our responsibility</h3>
		<p>
			Mobile networks and other suppliers deliver what you buy, and they can be
			slow or unavailable. Nothing in these terms takes away a right you have
			under Nigerian law, including the Federal Competition and Consumer
			Protection Act 2018.
		</p>

		<h3>Changes and law</h3>
		<p>
			We will tell you about an important change to these terms before it
			applies. Nigerian law applies to them.
		</p>

		<h3>Contact us</h3>
		<Contacts />
	</LegalPage>
);

export default Terms;
