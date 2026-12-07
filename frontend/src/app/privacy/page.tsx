import { LegalPage } from "@/components/LegalPage";

export default function PrivacyPage() {
    return (
        <LegalPage title="Privacy Policy">
            <section className="flex flex-col gap-3">
                <h2>Information this app handles</h2>
                <p>Where My Buck Go stores your account details, chat messages, confirmed activity records, and the receipt or moment photos you attach. Session cookies keep you signed in and protect requests against cross-site forgery. Do not submit sensitive data that you do not want stored in your personal ledger.</p>
            </section>
            <section className="flex flex-col gap-3">
                <h2>How information is used</h2>
                <p>Your data powers quick entry, photo understanding, activity history, and cashflow answers. When you use AI features, relevant message text or attached photos are sent to Google Gemini to prepare structured drafts or read-only queries. Always review each draft before confirming it.</p>
                <p>If you connect a personal Telegram bot, messages and photos sent in your paired private chat are processed by this app and Telegram. Your bot token is encrypted at rest. Disconnecting removes the saved connection and deletes the webhook.</p>
            </section>
            <section className="flex flex-col gap-3">
                <h2>Storage and service providers</h2>
                <p>The service runs on hosted compute, PostgreSQL with Row-Level Security, and private object storage. Providers process data solely to host and secure the service. Personal data is never sold or used for advertising.</p>
            </section>
            <section className="flex flex-col gap-3">
                <h2>Retention and your choices</h2>
                <p>Entries remain stored so you can browse your history, calendar, and moments. You can delete conversations, hide salary entries, export CSV records, or soft-delete entries in the app. For data access or account deletion requests, email <a className="text-ink underline underline-offset-2" href="mailto:hoangziet22@gmail.com">hoangziet22@gmail.com</a>.</p>
            </section>
            <section className="flex flex-col gap-3">
                <h2>Updates and contact</h2>
                <p>This policy may be updated as the product evolves. Questions can be sent to <a className="text-ink underline underline-offset-2" href="mailto:hoangziet22@gmail.com">hoangziet22@gmail.com</a>.</p>
            </section>
        </LegalPage>
    );
}
