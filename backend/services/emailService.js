const axios = require('axios');
require('dotenv').config();

// Mailjet's HTTPS Send API. Render (and most PaaS free tiers) block outbound SMTP
// on ports 25/465/587, so SMTP would hang until it times out. Port 443 always works.
const MAILJET_SEND_URL = 'https://api.mailjet.com/v3.1/send';
const MAILJET_SENDER_URL = 'https://api.mailjet.com/v3/REST/sender?limit=1';
const MAILJET_TIMEOUT_MS = 15000;

class EmailService {
  constructor() {
    this.mailjetApiKey = process.env.MAILJET_API_KEY;
    this.mailjetApiSecret = process.env.MAILJET_API_SECRET;
    this.fromEmail = process.env.MAILJET_FROM_EMAIL;

    if (this.getMissingConfiguration().length) {
      console.error('WARNING: Mailjet email is not configured; set MAILJET_API_KEY, MAILJET_API_SECRET, and MAILJET_FROM_EMAIL');
    }
  }

  // Send OTP email
  async sendOTPEmail(recipientEmail, otpCode, purpose = 'email_verification') {
    return this.sendEmail(
      recipientEmail,
      this.getEmailSubject(purpose),
      this.getEmailTemplate(otpCode, purpose),
      'OTP'
    );
  }

  getMissingConfiguration() {
    const missing = [];
    if (!this.mailjetApiKey) missing.push('MAILJET_API_KEY');
    if (!this.mailjetApiSecret) missing.push('MAILJET_API_SECRET');
    if (!this.fromEmail) missing.push('MAILJET_FROM_EMAIL');
    return missing;
  }

  // "NEXUS <noreply@example.com>" -> { Name: 'NEXUS', Email: 'noreply@example.com' }
  getFromAddress() {
    const raw = (this.fromEmail || '').trim();
    const match = raw.match(/^(.*)<([^>]+)>$/);
    if (!match) return { Email: raw };

    const name = match[1].trim().replace(/^"|"$/g, '');
    const email = match[2].trim();
    return name ? { Email: email, Name: name } : { Email: email };
  }

  async sendEmail(recipientEmail, subject, htmlContent, emailType) {
    const missing = this.getMissingConfiguration();
    if (missing.length) {
      const error = `Email service is not configured. Missing: ${missing.join(', ')}`;
      console.error(error);
      return { success: false, error };
    }

    try {
      const response = await axios.post(
        MAILJET_SEND_URL,
        {
          Messages: [
            {
              From: this.getFromAddress(),
              To: [{ Email: recipientEmail }],
              Subject: subject,
              HTMLPart: htmlContent
            }
          ]
        },
        {
          auth: {
            username: this.mailjetApiKey,
            password: this.mailjetApiSecret
          },
          timeout: MAILJET_TIMEOUT_MS
        }
      );

      const message = response.data && response.data.Messages && response.data.Messages[0];
      if (!message || message.Status !== 'success') {
        const reasons = (message && message.Errors ? message.Errors : [])
          .map((entry) => entry.ErrorMessage)
          .filter(Boolean);
        throw new Error(reasons.join('; ') || 'Mailjet rejected the message');
      }

      const recipient = (message.To && message.To[0]) || {};
      return {
        success: true,
        messageId: String(recipient.MessageID || recipient.MessageUUID || '')
      };
    } catch (error) {
      const apiError = error.response && error.response.data;
      const details = (apiError && (apiError.ErrorMessage || apiError.ErrorInfo)) || error.message || 'Failed to send email';
      console.error(`ERROR: Failed to send ${emailType} email:`, details);
      return {
        success: false,
        error: details
      };
    }
  }

  // Get email subject based on purpose
  getEmailSubject(purpose) {
    switch (purpose) {
      case 'email_verification':
        return 'NEXUS - Verify Your Email Address';
      case 'password_reset':
        return 'NEXUS - Password Reset Code';
      case 'login_verification':
        return 'NEXUS - Login Verification Code';
      default:
        return 'NEXUS - Verification Code';
    }
  }

  // Get email template
  getEmailTemplate(otpCode, purpose) {
    const purposeText = this.getPurposeText(purpose);
    
    return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>NEXUS Verification Code</title>
    </head>
    <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f5f5f5;">
        <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f5f5f5; padding: 40px 20px;">
            <tr>
                <td align="center">
                    <table width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
                        <!-- Header -->
                        <tr>
                            <td style="background: linear-gradient(135deg, #0D3B22 0%, #165a3a 100%); padding: 40px 30px; text-align: center;">
                                <h1 style="margin: 0; color: #ffffff; font-size: 32px; font-weight: 700;">🎓 NEXUS</h1>
                                <p style="margin: 10px 0 0 0; color: #F0FBF5; font-size: 16px;">University Skill Exchange Platform</p>
                            </td>
                        </tr>
                        
                        <!-- Content -->
                        <tr>
                            <td style="padding: 40px 30px;">
                                <h2 style="margin: 0 0 20px 0; color: #1A1A2E; font-size: 24px; font-weight: 600;">Verification Required</h2>
                                <p style="margin: 0 0 20px 0; color: #4A5568; font-size: 16px; line-height: 1.6;">Hello,</p>
                                <p style="margin: 0 0 30px 0; color: #4A5568; font-size: 16px; line-height: 1.6;">${purposeText}</p>
                                
                                <!-- OTP Code Card -->
                                <table width="100%" cellpadding="0" cellspacing="0" style="margin: 30px 0;">
                                    <tr>
                                        <td style="background: linear-gradient(135deg, #0D3B22 0%, #165a3a 100%); border-radius: 16px; padding: 32px 24px; text-align: center;">
                                            <p style="margin: 0 0 16px 0; color: rgba(255,255,255,0.7); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 3px;">Your Reset Code</p>
                                            <p style="margin: 0 0 16px 0; color: #ffffff; font-size: 48px; font-weight: 700; letter-spacing: 12px; font-family: 'Courier New', Courier, monospace;">${otpCode}</p>
                                            <p style="margin: 0; color: rgba(255,255,255,0.6); font-size: 12px;">Valid for 10 minutes &nbsp;·&nbsp; Do not share this code</p>
                                        </td>
                                    </tr>
                                </table>
                                
                                <!-- Security Notice -->
                                <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #FFF3CD; border: 2px solid #FFE69C; border-radius: 8px; margin: 30px 0;">
                                    <tr>
                                        <td style="padding: 20px;">
                                            <p style="margin: 0 0 10px 0; color: #856404; font-size: 16px; font-weight: 600;">⚠️ Security Notice:</p>
                                            <ul style="margin: 0; padding-left: 20px; color: #856404; font-size: 14px; line-height: 1.8;">
                                                <li>This code expires in <strong>10 minutes</strong></li>
                                                <li>Never share this code with anyone</li>
                                                <li>NEXUS staff will never ask for this code</li>
                                                <li>If you didn't request this, please ignore this email</li>
                                            </ul>
                                        </td>
                                    </tr>
                                </table>
                                
                                <p style="margin: 30px 0 0 0; color: #4A5568; font-size: 14px; line-height: 1.6;">If you're having trouble or didn't request this code, please contact our support team.</p>
                                
                                <p style="margin: 30px 0 0 0; color: #4A5568; font-size: 16px; line-height: 1.6;">
                                    Best regards,<br>
                                    <strong>The NEXUS Team</strong>
                                </p>
                            </td>
                        </tr>
                        
                        <!-- Footer -->
                        <tr>
                            <td style="background-color: #F7FAFC; padding: 30px; text-align: center; border-top: 1px solid #E2E8F0;">
                                <p style="margin: 0; color: #718096; font-size: 12px; line-height: 1.6;">
                                    This is an automated message from NEXUS Platform.<br>
                                    Please do not reply to this email.
                                </p>
                                <p style="margin: 15px 0 0 0; color: #A0AEC0; font-size: 11px;">
                                    © ${new Date().getFullYear()} NEXUS Platform. All rights reserved.
                                </p>
                            </td>
                        </tr>
                    </table>
                </td>
            </tr>
        </table>
    </body>
    </html>
    `;
  }

  // Get purpose-specific text
  getPurposeText(purpose) {
    switch (purpose) {
      case 'email_verification':
        return 'Please use the following verification code to complete your NEXUS account registration:';
      case 'password_reset':
        return 'Please use the following code to reset your NEXUS account password:';
      case 'login_verification':
        return 'Please use the following code to complete your login to NEXUS:';
      default:
        return 'Please use the following verification code:';
    }
  }

  // Send password reset email with temporary password
  async sendPasswordResetEmail(recipientEmail, userName, temporaryPassword) {
    return this.sendEmail(
      recipientEmail,
      'NEXUS - Your Password Has Been Reset',
      this.getPasswordResetTemplate(userName, temporaryPassword),
      'password reset'
    );
  }

  // Get password reset email template
  getPasswordResetTemplate(userName, temporaryPassword) {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Password Reset - NEXUS</title>
      </head>
      <body style="margin: 0; padding: 0; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; background-color: #f5f5f5;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f5f5f5; padding: 40px 20px;">
          <tr>
            <td align="center">
              <table role="presentation" cellpadding="0" cellspacing="0" width="600" style="background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
                
                <!-- Header with gradient -->
                <tr>
                  <td style="background: linear-gradient(135deg, #0D3B22 0%, #165a3a 100%); padding: 40px 40px 30px; text-align: center;">
                    <h1 style="margin: 0; color: #ffffff; font-size: 28px; font-weight: 700; letter-spacing: -0.5px;">
                      NEXUS
                    </h1>
                    <p style="margin: 8px 0 0; color: rgba(255, 255, 255, 0.9); font-size: 14px;">
                      Skill Exchange Platform
                    </p>
                  </td>
                </tr>

                <!-- Content -->
                <tr>
                  <td style="padding: 40px;">
                    <h2 style="margin: 0 0 16px; color: #1A1A2E; font-size: 24px; font-weight: 600;">
                      Password Reset Approved
                    </h2>
                    
                    <p style="margin: 0 0 24px; color: #4A5568; font-size: 16px; line-height: 1.6;">
                      Hello ${userName},
                    </p>

                    <p style="margin: 0 0 24px; color: #4A5568; font-size: 16px; line-height: 1.6;">
                      Your password reset request has been approved by an administrator. Below is your temporary password:
                    </p>

                    <!-- Temporary Password Box -->
                    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin: 0 0 24px;">
                      <tr>
                        <td style="background-color: #F0FBF5; border: 2px solid #0D3B22; border-radius: 12px; padding: 24px; text-align: center;">
                          <p style="margin: 0 0 8px; color: #4A5568; font-size: 14px; font-weight: 500; text-transform: uppercase; letter-spacing: 1px;">
                            Temporary Password
                          </p>
                          <p style="margin: 0; color: #0D3B22; font-size: 32px; font-weight: 700; font-family: 'Courier New', monospace; letter-spacing: 4px;">
                            ${temporaryPassword}
                          </p>
                        </td>
                      </tr>
                    </table>

                    <div style="background-color: #FFF4E6; border-left: 4px solid #F59E0B; padding: 16px; margin: 0 0 24px; border-radius: 8px;">
                      <p style="margin: 0 0 8px; color: #92400E; font-size: 14px; font-weight: 600;">
                        ⚠️ Important Security Notice
                      </p>
                      <ul style="margin: 0; padding-left: 20px; color: #92400E; font-size: 14px; line-height: 1.6;">
                        <li>You must change this password immediately upon logging in</li>
                        <li>This is a temporary password - do not share it with anyone</li>
                        <li>Choose a strong, unique password when changing it</li>
                        <li>If you did not request this reset, contact support immediately</li>
                      </ul>
                    </div>

                    <p style="margin: 0 0 24px; color: #4A5568; font-size: 16px; line-height: 1.6;">
                      To log in and change your password:
                    </p>

                    <ol style="margin: 0 0 24px; padding-left: 20px; color: #4A5568; font-size: 16px; line-height: 1.8;">
                      <li>Go to the NEXUS login page</li>
                      <li>Enter your email and the temporary password above</li>
                      <li>You will be prompted to create a new password</li>
                      <li>Choose a strong password with at least 8 characters</li>
                    </ol>

                    <p style="margin: 0; color: #718096; font-size: 14px; line-height: 1.6;">
                      If you have any questions or concerns, please contact the NEXUS support team.
                    </p>
                  </td>
                </tr>

                <!-- Footer -->
                <tr>
                  <td style="background-color: #F7FAFC; padding: 24px 40px; text-align: center; border-top: 1px solid #E2E8F0;">
                    <p style="margin: 0 0 8px; color: #718096; font-size: 12px;">
                      This email was sent by NEXUS - University of Botswana Skill Exchange Platform
                    </p>
                    <p style="margin: 0; color: #A0AEC0; font-size: 12px;">
                      © ${new Date().getFullYear()} NEXUS. All rights reserved.
                    </p>
                  </td>
                </tr>

              </table>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `;
  }

  // Welcome deposit email HTML template
  getWelcomeDepositTemplate(userName, credits) {
    return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Welcome to NEXUS!</title>
    </head>
    <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f5f5f5;">
        <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f5f5f5; padding: 40px 20px;">
            <tr>
                <td align="center">
                    <table width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
                        <!-- Header -->
                        <tr>
                            <td style="background: linear-gradient(135deg, #0D3B22 0%, #165a3a 100%); padding: 40px 40px 30px; text-align: center;">
                                <h1 style="margin: 0; color: #ffffff; font-size: 32px; font-weight: 700; letter-spacing: -0.5px;">🎓 NEXUS</h1>
                                <p style="margin: 8px 0 0; color: rgba(255,255,255,0.9); font-size: 14px;">University Skill Exchange Platform</p>
                            </td>
                        </tr>

                        <!-- Content -->
                        <tr>
                            <td style="padding: 40px;">
                                <h2 style="margin: 0 0 16px; color: #1A1A2E; font-size: 24px; font-weight: 600;">Welcome, ${userName}!</h2>
                                <p style="margin: 0 0 24px; color: #4A5568; font-size: 16px; line-height: 1.6;">
                                    Your NEXUS account has been successfully created and verified. You're now ready to start exchanging skills with fellow students at the University of Botswana.
                                </p>

                                <!-- Welcome Deposit Box -->
                                <table width="100%" cellpadding="0" cellspacing="0" style="background: linear-gradient(135deg, #F0FBF5 0%, #E0F5E9 100%); border: 2px solid #0D3B22; border-radius: 12px; margin: 0 0 30px;">
                                    <tr>
                                        <td style="padding: 30px; text-align: center;">
                                            <p style="margin: 0 0 8px; color: #0D3B22; font-size: 14px; text-transform: uppercase; letter-spacing: 1px; font-weight: 600;">Welcome Deposit</p>
                                            <p style="margin: 0 0 12px; color: #0D3B22; font-size: 48px; font-weight: 700;">${credits} Credits</p>
                                            <p style="margin: 0; color: #4A5568; font-size: 14px; line-height: 1.6;">
                                                Have been added to your account to get you started!
                                            </p>
                                        </td>
                                    </tr>
                                </table>

                                <h3 style="margin: 0 0 16px; color: #1A1A2E; font-size: 18px; font-weight: 600;">What You Can Do:</h3>
                                <ul style="margin: 0 0 24px; padding-left: 20px; color: #4A5568; font-size: 15px; line-height: 1.8;">
                                    <li><strong>Browse skills</strong> offered by other students</li>
                                    <li><strong>Request exchanges</strong> to learn new skills</li>
                                    <li><strong>Offer your own skills</strong> and earn credits</li>
                                    <li><strong>Build your profile</strong> with skills you possess and want to learn</li>
                                </ul>

                                <div style="background-color: #F0FBF5; border-left: 4px solid #0D3B22; padding: 16px; margin: 0 0 24px; border-radius: 8px;">
                                    <p style="margin: 0; color: #0D3B22; font-size: 14px; line-height: 1.6;">
                                        <strong>💡 Tip:</strong> Credits are our platform's currency. You earn them by teaching others and spend them to learn from peers. Each credit represents approximately one hour of skill exchange time.
                                    </p>
                                </div>

                                <p style="margin: 0 0 24px; color: #4A5568; font-size: 14px; line-height: 1.6;">
                                    We're excited to have you join our community of learners and teachers. Start exploring today!
                                </p>

                                <p style="margin: 0; color: #718096; font-size: 14px; line-height: 1.6;">
                                    Best regards,<br><strong>The NEXUS Team</strong>
                                </p>
                            </td>
                        </tr>

                        <!-- Footer -->
                        <tr>
                            <td style="background-color: #F7FAFC; padding: 24px 40px; text-align: center; border-top: 1px solid #E2E8F0;">
                                <p style="margin: 0 0 8px; color: #718096; font-size: 12px;">This is an automated message from NEXUS — University of Botswana Skill Exchange Platform</p>
                                <p style="margin: 0; color: #A0AEC0; font-size: 11px;">© ${new Date().getFullYear()} NEXUS Platform. All rights reserved.</p>
                            </td>
                        </tr>
                    </table>
                </td>
            </tr>
        </table>
    </body>
    </html>
    `;
  }

  // Test email service (optional - for debugging)
  async testConnection() {
    const missing = this.getMissingConfiguration();
    if (missing.length) {
      console.error(`ERROR: Mailjet email is not configured. Missing: ${missing.join(', ')}`);
      return false;
    }

    try {
      await axios.get(MAILJET_SENDER_URL, {
        auth: {
          username: this.mailjetApiKey,
          password: this.mailjetApiSecret
        },
        timeout: MAILJET_TIMEOUT_MS
      });
      return true;
    } catch (error) {
      console.error('ERROR: Email service configuration error:', error.message);
      return false;
    }
  }
}

module.exports = new EmailService();
