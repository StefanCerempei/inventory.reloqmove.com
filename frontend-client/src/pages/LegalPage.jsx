import React from 'react';
import { Link } from 'react-router-dom';
import '../styles/Legal.css';

// Datele firmei (aceleași ca pe app.reloqmove.com / reloqmove.com)
const CO = {
    legal: 'RELOQ Moving Services LLC',
    brand: 'RELOQ',
    address: '98 Mountain Gate Rd., Ashland, MA 01721',
    phone: '(508) 816-7230',
    email: 'info@reloqmove.com',
    web: 'https://www.reloqmove.com',
    law: 'the Commonwealth of Massachusetts, USA',
    usdot: '4182047',
    mc: '1623651',
    updated: 'December 22, 2026'
};

const Contact = () => (
    <p>
        {CO.legal}, {CO.address}. Phone <a href={`tel:+1${CO.phone.replace(/\D/g, '')}`}>{CO.phone}</a>, email{' '}
        <a href={`mailto:${CO.email}`}>{CO.email}</a>.
    </p>
);

const Terms = () => (
    <>
        <h1>Terms of Use</h1>
        <p className="legal-updated">Last updated: {CO.updated}</p>
        <p>
            RELOQ Inventory (inventory.reloqmove.com) is the system {CO.legal} (“RELOQ”, “we”) uses to record the inventory of your move: the
            items, their sticker numbers, their condition, photos, the checks made at each stage and the signatures. These terms apply to
            customers who sign or view documents in it and to the RELOQ staff who use it.
        </p>

        <h2>1. The inventory</h2>
        <p>
            At pickup, our crew lists each item with a sticker number and notes its visible condition using standard condition codes, with
            photos where useful. When you sign the pickup inventory, you confirm that the items listed, their sticker numbers and their
            described condition are correct and complete. Please read it before signing and tell the crew about anything missing or wrong.
        </p>
        <p>
            At each later stage (for example warehouse loading and unloading, and delivery) the crew checks every sticker. Missing items and
            any damage are recorded in the system with photos and are signed off by the person handing over and the person receiving.
        </p>

        <h2>2. Signatures</h2>
        <p>
            Signing on the crew’s device or through a link we send you is an electronic signature and has the same effect as signing on
            paper. Signed documents keep the text and the inventory exactly as they were when signed; a copy is available as a PDF.
        </p>

        <h2>3. Your documents link</h2>
        <p>
            After pickup and after delivery we may send you a private link by email or text message to view your inventory, download the
            PDF documents and leave feedback. Do not share the link: anyone who has it can see your documents. Links stop working a set
            number of days after delivery; call us if you need your documents again.
        </p>

        <h2>4. Claims</h2>
        <p>
            The inventory and the delivery check are the record we use if there is a claim for loss or damage. Report any damage or missing
            item before signing the delivery, or as soon as you notice it, by calling {CO.phone} or writing to {CO.email}. Our liability for
            loss or damage is governed by the moving agreement and the valuation you chose for your move, not by these terms.
        </p>

        <h2>5. Staff accounts</h2>
        <p>
            RELOQ staff and drivers get personal accounts. Keep your password private, use the system only for RELOQ jobs and record what
            you actually see. Every change is logged with your name and the time.
        </p>

        <h2>6. Availability</h2>
        <p>
            We work to keep the system available and the data safe, but it may be unavailable at times (for example without a mobile
            connection). The crew can then record the inventory on paper and enter it later.
        </p>

        <h2>7. Law and changes</h2>
        <p>
            These terms are governed by the laws of {CO.law}. We may update them; the date above shows the current version, and documents
            you already signed are not changed.
        </p>

        <h2>Contact</h2>
        <Contact />
        <p className="legal-small">
            U.S. DOT No. {CO.usdot} · MC No. {CO.mc}
        </p>
    </>
);

const Privacy = () => (
    <>
        <h1>Privacy Notice</h1>
        <p className="legal-updated">Last updated: {CO.updated}</p>
        <p>
            This notice explains what personal information {CO.legal} keeps in RELOQ Inventory (inventory.reloqmove.com), why, and for how
            long.
        </p>

        <h2>What we keep</h2>
        <ul>
            <li>Your name, phone numbers and email address.</li>
            <li>Pickup, delivery and storage addresses and the move date.</li>
            <li>The list of your items, their condition, photos of items and of any damage, and the checks made at each stage.</li>
            <li>Signatures (yours and our crew’s) and the names written with them.</li>
            <li>Feedback you leave through your documents link.</li>
            <li>For staff: name, email or phone, role, and a log of the actions taken in the system.</li>
        </ul>

        <h2>Why we use it</h2>
        <ul>
            <li>To carry out your move and keep track of every item until delivery.</li>
            <li>To send you your documents and contact you about your move.</li>
            <li>To handle claims for loss or damage and resolve disputes.</li>
            <li>To improve our service from your feedback.</li>
        </ul>
        <p>We do not sell your information and we do not use it for advertising.</p>

        <h2>Who can see it</h2>
        <p>
            Only RELOQ office staff and the crew assigned to your job. We use service providers to run the system: hosting and database
            (Hostinger), email delivery, and address lookup (the U.S. Census Bureau geocoder and OpenStreetMap, which receive only the
            address being typed). We may also share information when the law requires it, or with an insurer or a claims handler when a
            claim is made.
        </p>

        <h2>How long we keep it</h2>
        <p>
            Finished jobs, with their photos and signatures, are deleted automatically after 3 years, unless a claim or the law requires us to
            keep them longer. Your documents link stops working a set number of days after delivery.
        </p>

        <h2>Security</h2>
        <p>
            The system is served only over HTTPS. Staff log in with personal accounts, passwords are stored hashed, and every change is
            logged. Customer links are long random codes that cannot be guessed.
        </p>

        <h2>Your choices</h2>
        <p>
            You can ask us for a copy of your information, ask us to correct it, or ask us to delete it once your move and any claim are
            closed. Write to <a href={`mailto:${CO.email}`}>{CO.email}</a> or call {CO.phone}.
        </p>

        <h2>Contact</h2>
        <Contact />
    </>
);

/** Paginile publice /terms și /privacy (fără cont). */
const LegalPage = ({ kind }) => (
    <div className="legal">
        <header className="legal-head">
            <a href={CO.web} className="legal-brand">
                RELOQ <span>Inventory</span>
            </a>
            <nav>
                <Link to="/terms" className={kind === 'terms' ? 'on' : ''}>
                    Terms
                </Link>
                <Link to="/privacy" className={kind === 'privacy' ? 'on' : ''}>
                    Privacy
                </Link>
            </nav>
        </header>
        <main className="legal-main">{kind === 'privacy' ? <Privacy /> : <Terms />}</main>
    </div>
);

export default LegalPage;
