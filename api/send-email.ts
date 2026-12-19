import type { VercelRequest, VercelResponse } from '@vercel/node';
import { Resend } from 'resend';

const resend = new Resend(process.env.RESEND_API_KEY);

const COLORS = {
  cyan: '#06b6d4',
  blue: '#0ea5e9',
  blueDark: '#0284c7',
  dark: '#0f172a',
  white: '#ffffff',
  gray: '#f8fafc',
  border: '#e2e8f0',
  text: '#334155',
  muted: '#64748b',
};

const LOGO_URL = 'https://vmne9ccmbthkpv5j.public.blob.vercel-storage.com/logo-small--1--MnlsGxlWIgTb1QEODk0NpwnrxnrX29.jpg';

const getBaseTemplate = (content: string, ctaText?: string, ctaUrl?: string) => `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: ${COLORS.text}; margin: 0; padding: 0; background-color: ${COLORS.gray}; }
    .container { max-width: 600px; margin: 0 auto; background-color: ${COLORS.white}; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04); }
    .header { background-color: ${COLORS.white}; padding: 40px 32px 32px; text-align: center; }
    .header img { height: 44px; }
    .header-accent { height: 4px; background: linear-gradient(90deg, ${COLORS.cyan} 0%, ${COLORS.blue} 50%, ${COLORS.cyan} 100%); }
    .content { padding: 40px 32px; }
    .footer { background-color: ${COLORS.gray}; padding: 32px; text-align: center; font-size: 12px; color: ${COLORS.muted}; border-top: 1px solid ${COLORS.border}; }
    .card { background-color: ${COLORS.gray}; border-radius: 12px; padding: 28px; margin: 24px 0; border: 1px solid ${COLORS.border}; }
    .button { background: linear-gradient(135deg, ${COLORS.blue} 0%, ${COLORS.blueDark} 100%); color: ${COLORS.white}; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; display: inline-block; margin-top: 16px; box-shadow: 0 2px 8px rgba(14, 165, 233, 0.25); }
    h1 { color: ${COLORS.dark}; font-size: 24px; margin-top: 0; }
    .info-row { margin-bottom: 8px; display: flex; justify-content: space-between; }
    .info-label { font-weight: 600; color: #64748b; }
    .info-value { color: ${COLORS.dark}; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <img src="${LOGO_URL}" alt="Goodslister">
    </div>
    <div class="header-accent"></div>
    <div class="content">
      ${content}
      ${ctaText && ctaUrl ? `<div style="text-align: center; margin-top: 32px;"><a href="${ctaUrl}" class="button">${ctaText}</a></div>` : ''}
    </div>
    <div class="footer">
      <p>&copy; ${new Date().getFullYear()} GOODSLISTER LLC. All rights reserved.</p>
      <p>123 Adventure Way, Florida, USA</p>
      <div style="margin-top: 16px;">
        <a href="https://goodslister.com/terms" style="color: #64748b; margin: 0 8px;">Terms</a>
        <a href="https://goodslister.com/privacy" style="color: #64748b; margin: 0 8px;">Privacy</a>
      </div>
    </div>
  </div>
</body>
</html>
`;

export default async function handler(
  request: VercelRequest,
  response: VercelResponse,
) {
  if (request.method !== 'POST') {
    return response.status(405).json({ error: 'Method not allowed' });
  }

  const { type, to, data } = request.body;

  if (!process.env.RESEND_API_KEY) {
    console.warn('RESEND_API_KEY is not set. Skipping email.');
    return response.status(200).json({ success: true, message: 'Email skipped (no API key)' });
  }

  try {
    let subject = 'Goodslister Notification';
    let html = '';

    switch (type) {
      case 'welcome':
        subject = 'Welcome to Goodslister!';
        html = getBaseTemplate(`
          <h1>Welcome to the Adventure, ${data.name}!</h1>
          <p>We're thrilled to have you on board. Goodslister is the #1 marketplace for renting premium outdoor gear and vehicles.</p>
          <div class="card">
            <p><strong>What's next?</strong></p>
            <ul style="padding-left: 20px;">
              <li>Complete your profile</li>
              <li>Explore listings in your area</li>
              <li>List your own gear to start earning</li>
            </ul>
          </div>
        `, 'Explore Marketplace', 'https://goodslister.com/explore');
        break;

      case 'booking_request_host':
        subject = `New Booking Request: ${data.listingTitle}`;
        html = getBaseTemplate(`
          <h1>New Booking Request</h1>
          <p>${data.renterName} wants to rent your <strong>${data.listingTitle}</strong>.</p>
          <div class="card">
            <div class="info-row"><span class="info-label">Dates:</span> <span class="info-value">${data.startDate} - ${data.endDate}</span></div>
            <div class="info-row"><span class="info-label">Total Earning:</span> <span class="info-value">$${data.totalPrice}</span></div>
            <div class="info-row"><span class="info-label">Payment:</span> <span class="info-value">${data.paymentMethod}</span></div>
          </div>
          <p>Please review and respond to this request within 24 hours.</p>
        `, 'Review Request', `https://goodslister.com/userDashboard`);
        break;

      case 'booking_request_renter':
        subject = `Request Sent: ${data.listingTitle}`;
        html = getBaseTemplate(`
          <h1>Request Sent!</h1>
          <p>Your request to rent <strong>${data.listingTitle}</strong> has been sent to ${data.hostName}.</p>
          <div class="card">
            <div class="info-row"><span class="info-label">Dates:</span> <span class="info-value">${data.startDate} - ${data.endDate}</span></div>
            <div class="info-row"><span class="info-label">Estimated Total:</span> <span class="info-value">$${data.totalPrice}</span></div>
          </div>
          <p>We'll notify you as soon as the host responds.</p>
        `, 'View My Bookings', 'https://goodslister.com/userDashboard');
        break;

      case 'booking_confirmed':
        subject = `Booking Confirmed: ${data.listingTitle}`;
        html = getBaseTemplate(`
          <h1>Great news! Booking Confirmed</h1>
          <p>Your rental for <strong>${data.listingTitle}</strong> has been approved by ${data.hostName}.</p>
          <div class="card">
            <div class="info-row"><span class="info-label">Location:</span> <span class="info-value">${data.listingLocation}</span></div>
            <div class="info-row"><span class="info-label">Dates:</span> <span class="info-value">${data.startDate} - ${data.endDate}</span></div>
            <div class="info-row"><span class="info-label">Host Contact:</span> <span class="info-value">${data.hostPhone || 'N/A'}</span></div>
            <div class="info-row"><span class="info-label">Balance Due on Site:</span> <span class="info-value">$${data.balanceDueOnSite || '0.00'}</span></div>
          </div>
          <p>You can now message the host to coordinate the meeting point.</p>
        `, 'Chat with Host', `https://goodslister.com/inbox`);
        break;

      case 'booking_confirmed_host':
        subject = `Booking Confirmed: ${data.listingTitle}`;
        html = getBaseTemplate(`
          <h1>Booking Confirmed!</h1>
          <p>You've confirmed the booking for ${data.renterName} to rent your <strong>${data.listingTitle}</strong>.</p>
          <div class="card">
            <div class="info-row"><span class="info-label">Dates:</span> <span class="info-value">${data.startDate} - ${data.endDate}</span></div>
            <div class="info-row"><span class="info-label">Renter:</span> <span class="info-value">${data.renterName}</span></div>
            <div class="info-row"><span class="info-label">Total Earnings:</span> <span class="info-value">$${data.totalPrice}</span></div>
          </div>
          <p>Get ready! Coordinate with the renter through the inbox.</p>
        `, 'Go to Dashboard', 'https://goodslister.com/userDashboard');
        break;

      case 'booking_rejected':
        subject = `Update on your request for ${data.listingTitle}`;
        html = getBaseTemplate(`
          <h1>Booking Update</h1>
          <p>Unfortunately, ${data.hostName} was unable to confirm your request for <strong>${data.listingTitle}</strong>.</p>
          <div class="card">
            <p><strong>Reason:</strong> ${data.reason || 'Host unavailable for these dates.'}</p>
          </div>
          <p>Don't worry! There are many other listings available for your adventure.</p>
        `, 'Explore Other Listings', 'https://goodslister.com/explore');
        break;

      case 'booking_cancelled':
        subject = `Booking Cancelled: ${data.listingTitle}`;
        html = getBaseTemplate(`
          <h1>Booking Cancelled</h1>
          <p>The booking for <strong>${data.listingTitle}</strong> has been cancelled by ${data.cancelledBy}.</p>
          <div class="card">
            <div class="info-row"><span class="info-label">Dates:</span> <span class="info-value">${data.startDate} - ${data.endDate}</span></div>
            ${data.refundAmount ? `<div class="info-row"><span class="info-label">Refund Amount:</span> <span class="info-value">$${data.refundAmount}</span></div>` : ''}
          </div>
        `, 'Go to Home', 'https://goodslister.com');
        break;

      case 'payment_received':
        subject = `Payment Received: $${data.netPayout}`;
        html = getBaseTemplate(`
          <h1>Payment Received!</h1>
          <p>Your payout for the rental of <strong>${data.listingTitle}</strong> is on its way.</p>
          <div class="card">
            <div class="info-row"><span class="info-label">Gross Amount:</span> <span class="info-value">$${data.grossAmount}</span></div>
            <div class="info-row"><span class="info-label">Platform Fee:</span> <span class="info-value">-$${data.platformFee}</span></div>
            <div class="info-row" style="border-top: 1px solid #e2e8f0; padding-top: 8px; margin-top: 8px;">
              <span class="info-label" style="color: ${COLORS.dark}">Net Payout:</span> <span class="info-value" style="font-weight: 700;">$${data.netPayout}</span>
            </div>
            <div class="info-row"><span class="info-label">Expected Date:</span> <span class="info-value">${data.payoutDate || 'Incoming'}</span></div>
          </div>
        `, 'View Payouts', 'https://goodslister.com/userDashboard');
        break;

      case 'chat_message_new': { subject = `New message from ${data.senderName}`; html = getBaseTemplate(`<h1>New Message</h1><p><strong>${data.senderName}</strong> sent you a message about <strong>${data.listingTitle || 'a listing'}</strong>:</p><div class="card" style="border-left: 4px solid #06b6d4; padding-left: 16px;"><p style="font-style: italic; margin: 0;">${data.messagePreview}</p></div><p>Reply directly on Goodslister to keep the conversation going.</p>`, 'Reply Now', 'https://goodslister.com/#inbox'); break; }      case 'rental_reminder':
        subject = `Reminder: Your rental starts tomorrow!`;
        html = getBaseTemplate(`
          <h1>Ready for your adventure?</h1>
          <p>This is a reminder that your rental for <strong>${data.listingTitle}</strong> starts tomorrow!</p>
          <div class="card">
            <div class="info-row"><span class="info-label">Start Date:</span> <span class="info-value">${data.startDate}</span></div>
            <div class="info-row"><span class="info-label">Meeting Point:</span> <span class="info-value">${data.meetingPoint || 'Coordinate via chat'}</span></div>
            <div class="info-row"><span class="info-label">Host Phone:</span> <span class="info-value">${data.hostPhone || 'Check inbox'}</span></div>
          </div>
        `, 'View Booking Details', `https://goodslister.com/userDashboard`);
        break;

      case 'rental_reminder_host':
        subject = `Heads up: rental starts tomorrow (${data.listingTitle})`;
        html = getBaseTemplate(`
          <h1>Your gear goes out tomorrow</h1>
          <p>Hi ${data.hostName || 'there'},</p>
          <p><strong>${data.renterName || 'Your renter'}</strong> has a confirmed booking for your <strong>${data.listingTitle}</strong> starting tomorrow.</p>
          <div class="card">
            <div class="info-row"><span class="info-label">Start Date:</span> <span class="info-value">${data.startDate}</span></div>
            <div class="info-row"><span class="info-label">Meeting Point:</span> <span class="info-value">${data.meetingPoint || 'Coordinate via chat'}</span></div>
            <div class="info-row"><span class="info-label">Renter:</span> <span class="info-value">${data.renterName || '-'}</span></div>
          </div>
          <p>Prep the item, confirm the handover time with the renter, and get the Condition Report ready.</p>
        `, 'Open Dashboard', `https://goodslister.com/#userDashboard`);
        break;

      case 'rental_return_reminder':
        subject = `Reminder: return ${data.listingTitle} tomorrow`;
        html = getBaseTemplate(`
          <h1>Return is tomorrow</h1>
          <p>Hi ${data.renterName || 'there'},</p>
          <p>Your rental of <strong>${data.listingTitle}</strong> is scheduled to be returned <strong>tomorrow</strong>.</p>
          <div class="card">
            <div class="info-row"><span class="info-label">Return Date:</span> <span class="info-value">${data.endDate}</span></div>
            <div class="info-row"><span class="info-label">Return Location:</span> <span class="info-value">${data.meetingPoint || 'As agreed with host'}</span></div>
          </div>
          <p>Please make sure the item is in the same condition, fuel/battery is topped up as agreed, and coordinate the exact return time with the host. Late returns may incur late fees.</p>
        `, 'View Booking', `https://goodslister.com/#userDashboard`);
        break;

      case 'rental_return_reminder_host':
        subject = `Return incoming tomorrow (${data.listingTitle})`;
        html = getBaseTemplate(`
          <h1>Your gear comes back tomorrow</h1>
          <p>Hi ${data.hostName || 'there'},</p>
          <p><strong>${data.renterName || 'Your renter'}</strong> is scheduled to return your <strong>${data.listingTitle}</strong> tomorrow.</p>
          <div class="card">
            <div class="info-row"><span class="info-label">Return Date:</span> <span class="info-value">${data.endDate}</span></div>
            <div class="info-row"><span class="info-label">Return Location:</span> <span class="info-value">${data.meetingPoint || 'As agreed with renter'}</span></div>
          </div>
          <p>Have the Condition Report photos ready and be prepared to inspect the item.</p>
        `, 'Open Dashboard', `https://goodslister.com/#userDashboard`);
        break;

      case 'rental_overdue_renter':
        subject = `Overdue: please return ${data.listingTitle}`;
        html = getBaseTemplate(`
          <h1>Your rental is overdue</h1>
          <p>Hi ${data.renterName || 'there'},</p>
          <p>Your rental of <strong>${data.listingTitle}</strong> was scheduled to be returned on <strong>${data.endDate}</strong> and has not been checked in yet.</p>
          <p>Please return the item to the host as soon as possible. Late fees may apply per the rental agreement, and if the item is not returned within 24 hours of the scheduled return, it may be reported to law enforcement.</p>
          <p>If you need more time, please contact the host directly to arrange an extension.</p>
        `, 'Return Now', `https://goodslister.com/#userDashboard`);
        break;

      case 'rental_overdue_host':
        subject = `Rental is overdue: ${data.listingTitle}`;
        html = getBaseTemplate(`
          <h1>A rental is overdue</h1>
          <p>Hi ${data.hostName || 'there'},</p>
          <p><strong>${data.renterName || 'The renter'}</strong> has not returned your <strong>${data.listingTitle}</strong>, which was due on <strong>${data.endDate}</strong>.</p>
          <p>We have sent them a return reminder. If they do not return the item soon, you may contact them directly or open a support ticket via the Damage Center.</p>
        `, 'Open Dashboard', `https://goodslister.com/#userDashboard`);
        break;

      case 'review_request':
        subject = `How was your adventure with ${data.hostName}?`;
        html = getBaseTemplate(`
          <h1>How was it?</h1>
          <p>We hope you had an amazing experience renting the <strong>${data.listingTitle}</strong> from ${data.hostName}.</p>
          <p>Your feedback helps our community stay safe and reliable. Please take a moment to leave a review.</p>
        `, 'Leave a Review', `https://goodslister.com/userDashboard`);
        break;

      case 'damage_report_submitted': { subject = 'A damage report was submitted against you'; html = getBaseTemplate(`<h1>Damage Report Submitted</h1><p>Hi ${data.userName || 'there'},</p><p><strong>${data.reporterName}</strong> has submitted a damage report on your recent rental for <strong>$${data.claimedAmount}</strong>.</p><p><em>Description:</em> ${data.description}</p><p>You have <strong>48 hours</strong> to respond by accepting or disputing. If you don't respond, the claim will be automatically accepted.</p>`, 'Review Report', `https://goodslister.com/#damage/${data.reportId}`); break; }      case 'damage_accepted': { subject = 'Your damage report was accepted'; html = getBaseTemplate(`<h1>Report Accepted</h1><p>Hi ${data.userName || 'there'},</p><p><strong>${data.reportedName}</strong> has accepted your damage report of <strong>$${data.claimedAmount}</strong>. Our team will now review and process the payment.</p>`, 'View Report', `https://goodslister.com/#damage/${data.reportId}`); break; }      case 'damage_disputed': { subject = 'A damage report is being disputed'; html = getBaseTemplate(`<h1>Damage Report Disputed</h1><p>A damage report needs admin review.</p><p><strong>Reporter:</strong> ${data.reporterName}<br><strong>Reported:</strong> ${data.reportedName}<br><strong>Claimed:</strong> $${data.claimedAmount}</p><p><em>Dispute:</em> ${data.disputeNote}</p>`, 'Open Admin Center', `https://goodslister.com/#admin/damage/${data.reportId}`); break; }      case 'damage_captured': { subject = 'Damage claim resolved - deposit captured'; html = getBaseTemplate(`<h1>Deposit Captured</h1><p>Hi ${data.userName || 'there'},</p><p>Our team has reviewed the damage report and captured <strong>$${data.amount}</strong> from your security deposit (claimed: $${data.claimedAmount}).</p><p><em>Admin notes:</em> ${data.adminNotes || 'None'}</p>`, 'View Details', `https://goodslister.com/#damage/${data.reportId}`); break; }      case 'damage_released': { subject = 'Damage claim resolved - deposit released'; html = getBaseTemplate(`<h1>Deposit Released</h1><p>Hi ${data.userName || 'there'},</p><p>Great news! Our team reviewed the damage report and decided to release your full security deposit. No charges will be applied.</p>`, 'Explore Listings', 'https://goodslister.com/#explore'); break; }      default:
        subject = 'Goodslister Notification';
        html = getBaseTemplate(`<p>You have a new notification from Goodslister.</p>`);
    }

    await resend.emails.send({
      from: 'Goodslister <noreply@goodslister.com>',
      to: [to],
      subject: subject,
      html: html,
    });

    return response.status(200).json({ success: true });
  } catch (error) {
    console.error('Error sending email:', error);
    return response.status(500).json({ error: 'Failed to send email' });
  }
}

