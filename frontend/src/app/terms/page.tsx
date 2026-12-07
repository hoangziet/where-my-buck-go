import { LegalPage } from "@/components/LegalPage";

export default function TermsPage() {
    return (
        <LegalPage title="Terms of Use">
            <section className="flex flex-col gap-3">
                <h2>What the service does</h2>
                <p>Where My Buck Go is a personal tool for tracking money in and out, saving photos of receipts and moments, and answering questions about your cashflow. It is not a bank, accounting firm, tax adviser, or financial adviser.</p>
            </section>
            <section className="flex flex-col gap-3">
                <h2>Confirming AI suggestions</h2>
                <p>AI-generated descriptions, amounts, categories, timestamps, and answers may contain errors. You are responsible for reviewing each draft card and confirming only entries that are accurate. Nothing is written to your ledger without your explicit confirmation.</p>
            </section>
            <section className="flex flex-col gap-3">
                <h2>Account security and acceptable use</h2>
                <p>Keep your credentials and Telegram bot token private. Submit only content you are authorized to store, and do not attempt to disrupt, probe, or access another person&apos;s data.</p>
            </section>
            <section className="flex flex-col gap-3">
                <h2>Availability and updates</h2>
                <p>The service is provided as-is and may change or experience downtime. Export CSV backups of records you need independently. Continued use after updates constitutes acceptance of the revised terms.</p>
            </section>
            <section className="flex flex-col gap-3">
                <h2>Contact</h2>
                <p>Questions about these terms can be sent to <a className="text-ink underline underline-offset-2" href="mailto:hoangziet22@gmail.com">hoangziet22@gmail.com</a>.</p>
            </section>
        </LegalPage>
    );
}
