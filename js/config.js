/**
 * Travelove – Application Configuration
 *
 * IMPORTANT SECURITY NOTES:
 * - Only put your Supabase Project URL and public ANON / PUBLISHABLE key here.
 * - NEVER place your Supabase service_role key in any frontend file.
 * - Configure real support contact details below; leave blank if not yet ready.
 */

export const SUPABASE_CONFIG = {
    url: 'YOUR_SUPABASE_URL',
    anonKey: 'YOUR_SUPABASE_ANON_KEY',
    // Pinned stable Supabase JS v2 ESM build
    cdnUrl: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/+esm',
};

export const SUPPORT_CONFIG = {
    // Example: 'support@yourdomain.com' (leave empty until configured)
    email: '',
    // Digits only with country code, e.g. '15551234567' (leave empty until configured)
    whatsappNumber: '',
    whatsappDefaultMessage: 'Hello Travelove Support, I need assistance with my account or booking.',
    // Display phone number, e.g. '+1 (555) 123-4567' (leave empty until configured)
    phone: '',
    supportHours: 'Available 24/7 via online enquiry',
};

export const SITE_CONFIG = {
    brandName: 'Travelove',
    homepageUrl: 'index.html',
    loginUrl: 'login.html',
    registerUrl: 'register.html',
    dashboardUrl: 'dashboard.html',
    adminUrl: 'admin.html',
    pageSize: 10,
};
