-- ============================================================================
-- TRAVELOVE – SUPABASE POSTGRESQL SCHEMA, FUNCTIONS, TRIGGERS & RLS POLICIES
-- ============================================================================
-- Run this script once in your Supabase Dashboard -> SQL Editor.
-- Safe to re-run for tables/policies where noted; review before executing on
-- a database that already contains production data.
-- ============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. TABLES
-- ============================================================================

-- User profiles linked 1:1 with auth.users
CREATE TABLE IF NOT EXISTS public.profiles (
    id          uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name   text NOT NULL CHECK (char_length(trim(full_name)) >= 2),
    email       text NOT NULL,
    phone       text CHECK (phone IS NULL OR char_length(trim(phone)) >= 7),
    role        text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
    status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_status ON public.profiles(status);
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(lower(email));
CREATE INDEX IF NOT EXISTS idx_profiles_phone ON public.profiles(phone);

-- Destinations catalog (matches index.html)
CREATE TABLE IF NOT EXISTS public.destinations (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug        text NOT NULL UNIQUE,
    name        text NOT NULL,
    location    text NOT NULL,
    description text NOT NULL,
    image_url   text NOT NULL,
    rating      numeric(2,1) CHECK (rating IS NULL OR (rating >= 0 AND rating <= 5)),
    page_url    text NOT NULL DEFAULT 'index.html#destinations',
    is_active   boolean NOT NULL DEFAULT true,
    sort_order  integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Travel packages catalog (matches index.html)
CREATE TABLE IF NOT EXISTS public.packages (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug            text NOT NULL UNIQUE,
    name            text NOT NULL,
    destination     text NOT NULL,
    duration        text NOT NULL,
    description     text NOT NULL,
    highlights      text[] NOT NULL DEFAULT '{}',
    price_usd       numeric(10,2) NOT NULL CHECK (price_usd >= 0),
    price_unit      text NOT NULL DEFAULT 'person',
    image_url       text,
    is_featured     boolean NOT NULL DEFAULT false,
    badge_text      text,
    page_url        text NOT NULL DEFAULT 'index.html#packages',
    is_active       boolean NOT NULL DEFAULT true,
    sort_order      integer NOT NULL DEFAULT 0,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

-- Customer saved destinations
CREATE TABLE IF NOT EXISTS public.saved_destinations (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    destination_id  uuid NOT NULL REFERENCES public.destinations(id) ON DELETE CASCADE,
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, destination_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_destinations_user ON public.saved_destinations(user_id);

-- Customer saved travel packages
CREATE TABLE IF NOT EXISTS public.saved_packages (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    package_id  uuid NOT NULL REFERENCES public.packages(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, package_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_packages_user ON public.saved_packages(user_id);

-- Reference code generator helper
CREATE OR REPLACE FUNCTION public.generate_reference(p_prefix text)
RETURNS text
LANGUAGE sql
VOLATILE
AS $$
    SELECT p_prefix || '-' || upper(substring(encode(gen_random_bytes(5), 'hex') FROM 1 FOR 8));
$$;

-- Customer booking requests & history
CREATE TABLE IF NOT EXISTS public.bookings (
    id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_ref               text NOT NULL UNIQUE DEFAULT public.generate_reference('TRV-B'),
    user_id                   uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    package_id                uuid REFERENCES public.packages(id) ON DELETE SET NULL,
    destination_name          text NOT NULL,
    package_name              text,
    travel_start_date         date NOT NULL,
    travel_end_date           date NOT NULL,
    travellers                integer NOT NULL CHECK (travellers >= 1 AND travellers <= 50),
    estimated_total_usd       numeric(10,2) CHECK (estimated_total_usd IS NULL OR estimated_total_usd >= 0),
    special_requests          text,
    status                    text NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending', 'confirmed', 'rejected', 'cancelled')),
    cancellation_requested    boolean NOT NULL DEFAULT false,
    cancellation_reason       text,
    cancellation_requested_at timestamptz,
    admin_notes               text,
    completed_at              timestamptz,
    created_at                timestamptz NOT NULL DEFAULT now(),
    updated_at                timestamptz NOT NULL DEFAULT now(),
    CHECK (travel_end_date >= travel_start_date)
);

CREATE INDEX IF NOT EXISTS idx_bookings_user ON public.bookings(user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON public.bookings(status);
CREATE INDEX IF NOT EXISTS idx_bookings_start_date ON public.bookings(travel_start_date);
CREATE INDEX IF NOT EXISTS idx_bookings_cancel_req ON public.bookings(cancellation_requested) WHERE cancellation_requested = true;

-- Customer enquiries
CREATE TABLE IF NOT EXISTS public.enquiries (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    enquiry_ref       text NOT NULL UNIQUE DEFAULT public.generate_reference('TRV-E'),
    user_id           uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    destination_name  text,
    package_name      text,
    subject           text NOT NULL CHECK (char_length(trim(subject)) >= 3),
    message           text NOT NULL CHECK (char_length(trim(message)) >= 10),
    status            text NOT NULL DEFAULT 'new'
                        CHECK (status IN ('new', 'in_progress', 'responded', 'closed')),
    admin_response    text,
    responded_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    responded_at      timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_enquiries_user ON public.enquiries(user_id);
CREATE INDEX IF NOT EXISTS idx_enquiries_status ON public.enquiries(status);

-- ============================================================================
-- 2. SECURITY & AUTHORIZATION HELPER FUNCTIONS
-- ============================================================================

-- Checks whether the currently authenticated user is an active administrator.
-- Uses SECURITY DEFINER to avoid recursive RLS lookups on public.profiles.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE id = auth.uid()
          AND role = 'admin'
          AND status = 'active'
    );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- Generic updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_destinations_updated_at ON public.destinations;
CREATE TRIGGER trg_destinations_updated_at
    BEFORE UPDATE ON public.destinations
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_packages_updated_at ON public.packages;
CREATE TRIGGER trg_packages_updated_at
    BEFORE UPDATE ON public.packages
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_bookings_updated_at ON public.bookings;
CREATE TRIGGER trg_bookings_updated_at
    BEFORE UPDATE ON public.bookings
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_enquiries_updated_at ON public.enquiries;
CREATE TRIGGER trg_enquiries_updated_at
    BEFORE UPDATE ON public.enquiries
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Automatically provision a customer profile when a new user signs up.
-- SECURITY: Always assigns role = 'customer' regardless of user-supplied metadata.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_full_name text;
    v_phone text;
BEGIN
    v_full_name := coalesce(
        nullif(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
        split_part(coalesce(NEW.email, 'Traveler'), '@', 1)
    );
    v_phone := nullif(trim(NEW.raw_user_meta_data ->> 'phone'), '');

    INSERT INTO public.profiles (id, full_name, email, phone, role, status)
    VALUES (NEW.id, v_full_name, coalesce(NEW.email, ''), v_phone, 'customer', 'active')
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Keep profiles.email synchronized after a verified Supabase Auth email change.
CREATE OR REPLACE FUNCTION public.handle_auth_user_email_updated()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.email IS DISTINCT FROM OLD.email THEN
        UPDATE public.profiles
        SET email = NEW.email,
            updated_at = now()
        WHERE id = NEW.id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_updated ON auth.users;
CREATE TRIGGER on_auth_user_email_updated
    AFTER UPDATE OF email ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_email_updated();

-- Defense in depth: prevent non-admins from escalating privileges or altering
-- protected profile fields even if they attempt a crafted UPDATE statement.
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- Allow trusted SQL Editor / service_role sessions (no JWT uid)
    IF auth.uid() IS NULL THEN
        RETURN NEW;
    END IF;

    IF NOT public.is_admin() THEN
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.role IS DISTINCT FROM OLD.role
           OR NEW.status IS DISTINCT FROM OLD.status
           OR NEW.email IS DISTINCT FROM OLD.email
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'You are not permitted to modify protected account fields.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- Automatically compute/validate estimated total when a booking references a package
CREATE OR REPLACE FUNCTION public.prepare_booking_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_price numeric(10,2);
    v_pkg_name text;
BEGIN
    -- Enforce initial pending status for non-admin inserts
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
        NEW.status := 'pending';
        NEW.cancellation_requested := false;
        NEW.cancellation_reason := NULL;
        NEW.cancellation_requested_at := NULL;
        NEW.admin_notes := NULL;
        NEW.completed_at := NULL;
    END IF;

    IF NEW.package_id IS NOT NULL THEN
        SELECT price_usd, name INTO v_price, v_pkg_name
        FROM public.packages
        WHERE id = NEW.package_id;

        IF v_price IS NOT NULL THEN
            NEW.estimated_total_usd := v_price * NEW.travellers;
            IF NEW.package_name IS NULL OR trim(NEW.package_name) = '' THEN
                NEW.package_name := v_pkg_name;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prepare_booking_insert ON public.bookings;
CREATE TRIGGER trg_prepare_booking_insert
    BEFORE INSERT ON public.bookings
    FOR EACH ROW EXECUTE FUNCTION public.prepare_booking_insert();

-- ============================================================================
-- 3. SECURE RPC FUNCTIONS
-- ============================================================================

-- Customer cancellation request flow:
-- - Pending bookings before travel date: marks cancellation_requested = true and
--   moves status to 'cancelled' immediately.
-- - Confirmed bookings before travel date: flags cancellation_requested = true
--   for administrator review (does NOT directly overwrite status = 'confirmed').
-- - Rejected / already cancelled / past bookings: rejected with clear error.
CREATE OR REPLACE FUNCTION public.request_booking_cancellation(
    p_booking_id uuid,
    p_reason text DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_booking public.bookings;
    v_clean_reason text;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT * INTO v_booking
    FROM public.bookings
    WHERE id = p_booking_id
      AND user_id = auth.uid()
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Booking not found or access denied.';
    END IF;

    IF v_booking.status NOT IN ('pending', 'confirmed') THEN
        RAISE EXCEPTION 'Only pending or confirmed bookings are eligible for cancellation.';
    END IF;

    IF v_booking.travel_start_date < current_date THEN
        RAISE EXCEPTION 'Past or ongoing trips cannot be cancelled online. Please contact support.';
    END IF;

    IF v_booking.cancellation_requested AND v_booking.status = 'confirmed' THEN
        RAISE EXCEPTION 'A cancellation request is already pending admin review for this booking.';
    END IF;

    v_clean_reason := nullif(trim(coalesce(p_reason, '')), '');

    IF v_booking.status = 'pending' THEN
        UPDATE public.bookings
        SET status = 'cancelled',
            cancellation_requested = true,
            cancellation_reason = coalesce(v_clean_reason, 'Cancelled by customer while pending.'),
            cancellation_requested_at = now(),
            updated_at = now()
        WHERE id = p_booking_id
        RETURNING * INTO v_booking;
    ELSE
        -- Confirmed booking: submit cancellation request for admin approval
        UPDATE public.bookings
        SET cancellation_requested = true,
            cancellation_reason = coalesce(v_clean_reason, 'Customer requested cancellation.'),
            cancellation_requested_at = now(),
            updated_at = now()
        WHERE id = p_booking_id
        RETURNING * INTO v_booking;
    END IF;

    RETURN v_booking;
END;
$$;

REVOKE ALL ON FUNCTION public.request_booking_cancellation(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_booking_cancellation(uuid, text) TO authenticated;

-- Admin-only overview statistics in a single secure round-trip.
CREATE OR REPLACE FUNCTION public.get_admin_overview_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_result jsonb;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Administrator authorization required.';
    END IF;

    SELECT jsonb_build_object(
        'total_customers', (
            SELECT count(*) FROM public.profiles WHERE role = 'customer'
        ),
        'active_customers', (
            SELECT count(*) FROM public.profiles WHERE role = 'customer' AND status = 'active'
        ),
        'total_saved_destinations', (
            SELECT count(*) FROM public.saved_destinations
        ),
        'total_saved_packages', (
            SELECT count(*) FROM public.saved_packages
        ),
        'total_bookings', (
            SELECT count(*) FROM public.bookings
        ),
        'pending_bookings', (
            SELECT count(*) FROM public.bookings WHERE status = 'pending'
        ),
        'confirmed_bookings', (
            SELECT count(*) FROM public.bookings WHERE status = 'confirmed'
        ),
        'rejected_bookings', (
            SELECT count(*) FROM public.bookings WHERE status = 'rejected'
        ),
        'cancelled_bookings', (
            SELECT count(*) FROM public.bookings WHERE status = 'cancelled'
        ),
        'cancellation_requests', (
            SELECT count(*) FROM public.bookings
            WHERE cancellation_requested = true AND status = 'confirmed'
        ),
        'total_enquiries', (
            SELECT count(*) FROM public.enquiries
        ),
        'new_enquiries', (
            SELECT count(*) FROM public.enquiries WHERE status = 'new'
        ),
        'in_progress_enquiries', (
            SELECT count(*) FROM public.enquiries WHERE status = 'in_progress'
        ),
        'responded_enquiries', (
            SELECT count(*) FROM public.enquiries WHERE status = 'responded'
        )
    ) INTO v_result;

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_overview_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_overview_stats() TO authenticated;

-- Admin-only booking status update helper (also handles clearing/approving cancellation requests)
CREATE OR REPLACE FUNCTION public.admin_update_booking(
    p_booking_id uuid,
    p_status text,
    p_admin_notes text DEFAULT NULL,
    p_clear_cancel_request boolean DEFAULT false
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_booking public.bookings;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Administrator authorization required.';
    END IF;

    IF p_status NOT IN ('pending', 'confirmed', 'rejected', 'cancelled') THEN
        RAISE EXCEPTION 'Invalid booking status: %', p_status;
    END IF;

    UPDATE public.bookings
    SET status = p_status,
        admin_notes = nullif(trim(coalesce(p_admin_notes, admin_notes, '')), ''),
        cancellation_requested = CASE
            WHEN p_clear_cancel_request OR p_status IN ('cancelled', 'rejected') THEN false
            ELSE cancellation_requested
        END,
        updated_at = now()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Booking not found.';
    END IF;

    RETURN v_booking;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_booking(uuid, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_booking(uuid, text, text, boolean) TO authenticated;

-- ============================================================================
-- 4. ROW LEVEL SECURITY (RLS)
-- ============================================================================

ALTER TABLE public.profiles           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.destinations       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packages           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_packages     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enquiries          ENABLE ROW LEVEL SECURITY;

-- ---- PROFILES ----
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
    ON public.profiles FOR SELECT
    USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_insert_own_customer" ON public.profiles;
CREATE POLICY "profiles_insert_own_customer"
    ON public.profiles FOR INSERT
    WITH CHECK (
        id = auth.uid()
        AND role = 'customer'
        AND status = 'active'
    );

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin"
    ON public.profiles FOR UPDATE
    USING (id = auth.uid() OR public.is_admin())
    WITH CHECK (
        public.is_admin()
        OR (id = auth.uid() AND role = 'customer' AND status = 'active')
    );

-- ---- DESTINATIONS ----
DROP POLICY IF EXISTS "destinations_public_read" ON public.destinations;
CREATE POLICY "destinations_public_read"
    ON public.destinations FOR SELECT
    USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS "destinations_admin_insert" ON public.destinations;
CREATE POLICY "destinations_admin_insert"
    ON public.destinations FOR INSERT
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "destinations_admin_update" ON public.destinations;
CREATE POLICY "destinations_admin_update"
    ON public.destinations FOR UPDATE
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "destinations_admin_delete" ON public.destinations;
CREATE POLICY "destinations_admin_delete"
    ON public.destinations FOR DELETE
    USING (public.is_admin());

-- ---- PACKAGES ----
DROP POLICY IF EXISTS "packages_public_read" ON public.packages;
CREATE POLICY "packages_public_read"
    ON public.packages FOR SELECT
    USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS "packages_admin_insert" ON public.packages;
CREATE POLICY "packages_admin_insert"
    ON public.packages FOR INSERT
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "packages_admin_update" ON public.packages;
CREATE POLICY "packages_admin_update"
    ON public.packages FOR UPDATE
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "packages_admin_delete" ON public.packages;
CREATE POLICY "packages_admin_delete"
    ON public.packages FOR DELETE
    USING (public.is_admin());

-- ---- SAVED DESTINATIONS ----
DROP POLICY IF EXISTS "saved_destinations_select" ON public.saved_destinations;
CREATE POLICY "saved_destinations_select"
    ON public.saved_destinations FOR SELECT
    USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "saved_destinations_insert_own" ON public.saved_destinations;
CREATE POLICY "saved_destinations_insert_own"
    ON public.saved_destinations FOR INSERT
    WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "saved_destinations_delete_own_or_admin" ON public.saved_destinations;
CREATE POLICY "saved_destinations_delete_own_or_admin"
    ON public.saved_destinations FOR DELETE
    USING (user_id = auth.uid() OR public.is_admin());

-- ---- SAVED PACKAGES ----
DROP POLICY IF EXISTS "saved_packages_select" ON public.saved_packages;
CREATE POLICY "saved_packages_select"
    ON public.saved_packages FOR SELECT
    USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "saved_packages_insert_own" ON public.saved_packages;
CREATE POLICY "saved_packages_insert_own"
    ON public.saved_packages FOR INSERT
    WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "saved_packages_delete_own_or_admin" ON public.saved_packages;
CREATE POLICY "saved_packages_delete_own_or_admin"
    ON public.saved_packages FOR DELETE
    USING (user_id = auth.uid() OR public.is_admin());

-- ---- BOOKINGS ----
DROP POLICY IF EXISTS "bookings_select_own_or_admin" ON public.bookings;
CREATE POLICY "bookings_select_own_or_admin"
    ON public.bookings FOR SELECT
    USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "bookings_insert_own_pending" ON public.bookings;
CREATE POLICY "bookings_insert_own_pending"
    ON public.bookings FOR INSERT
    WITH CHECK (
        user_id = auth.uid()
        AND status = 'pending'
        AND cancellation_requested = false
        AND admin_notes IS NULL
    );

-- Only admins may directly UPDATE bookings; customers use request_booking_cancellation() RPC.
DROP POLICY IF EXISTS "bookings_update_admin_only" ON public.bookings;
CREATE POLICY "bookings_update_admin_only"
    ON public.bookings FOR UPDATE
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "bookings_delete_admin_only" ON public.bookings;
CREATE POLICY "bookings_delete_admin_only"
    ON public.bookings FOR DELETE
    USING (public.is_admin());

-- ---- ENQUIRIES ----
DROP POLICY IF EXISTS "enquiries_select_own_or_admin" ON public.enquiries;
CREATE POLICY "enquiries_select_own_or_admin"
    ON public.enquiries FOR SELECT
    USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "enquiries_insert_own_new" ON public.enquiries;
CREATE POLICY "enquiries_insert_own_new"
    ON public.enquiries FOR INSERT
    WITH CHECK (
        user_id = auth.uid()
        AND status = 'new'
        AND admin_response IS NULL
        AND responded_by IS NULL
        AND responded_at IS NULL
    );

DROP POLICY IF EXISTS "enquiries_update_admin_only" ON public.enquiries;
CREATE POLICY "enquiries_update_admin_only"
    ON public.enquiries FOR UPDATE
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "enquiries_delete_admin_only" ON public.enquiries;
CREATE POLICY "enquiries_delete_admin_only"
    ON public.enquiries FOR DELETE
    USING (public.is_admin());

-- ============================================================================
-- 5. SEED DATA (matches existing index.html destinations & packages)
-- ============================================================================

INSERT INTO public.destinations (slug, name, location, description, image_url, rating, page_url, sort_order)
VALUES
    (
        'maldives',
        'Maldives',
        'Indian Ocean',
        'Overwater villas, vibrant coral reefs, and crystal-clear lagoons designed for pure island relaxation.',
        'https://images.unsplash.com/photo-1514282401047-d79a71a590e8?auto=format&fit=crop&w=1000&q=80',
        4.9,
        'index.html#destinations',
        1
    ),
    (
        'bali',
        'Bali',
        'Indonesia',
        'Lush rice terraces, iconic cliffside temples, peaceful beaches, and rich island traditions.',
        'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=1000&q=80',
        4.8,
        'index.html#destinations',
        2
    ),
    (
        'switzerland',
        'Switzerland',
        'Europe',
        'Snow-capped Alpine peaks, scenic train journeys, and mirror-like lakes in charming villages.',
        'https://images.unsplash.com/photo-1659467551787-ddf025992ae7?auto=format&fit=crop&w=1000&q=80',
        4.9,
        'index.html#destinations',
        3
    ),
    (
        'thailand',
        'Thailand',
        'Southeast Asia',
        'Dramatic limestone islands, golden temples, bustling street markets, and warm hospitality.',
        'https://images.unsplash.com/photo-1552465011-b4e21bf6e79a?auto=format&fit=crop&w=1000&q=80',
        4.8,
        'index.html#destinations',
        4
    )
ON CONFLICT (slug) DO UPDATE SET
    name = EXCLUDED.name,
    location = EXCLUDED.location,
    description = EXCLUDED.description,
    image_url = EXCLUDED.image_url,
    rating = EXCLUDED.rating,
    page_url = EXCLUDED.page_url,
    sort_order = EXCLUDED.sort_order;

INSERT INTO public.packages (slug, name, destination, duration, description, highlights, price_usd, price_unit, image_url, is_featured, badge_text, page_url, sort_order)
VALUES
    (
        'tropical-island-escape',
        'Tropical Island Escape',
        'Maldives',
        '5 Days / 4 Nights',
        'Unwind by turquoise waters with resort comfort, guided snorkeling, and seamless island transfers.',
        ARRAY[
            '4-night oceanfront resort stay',
            'Return airport speedboat transfers',
            'Daily breakfast included',
            'Half-day reef snorkeling tour'
        ],
        1299.00,
        'person',
        'https://images.unsplash.com/photo-1514282401047-d79a71a590e8?auto=format&fit=crop&w=1000&q=80',
        false,
        NULL,
        'index.html#packages',
        1
    ),
    (
        'island-culture-discovery',
        'Island & Culture Discovery',
        'Bali & Thailand',
        '8 Days / 7 Nights',
        'Pair Bali''s serene temples and terraces with Thailand''s iconic islands in one balanced adventure.',
        ARRAY[
            '7 nights in boutique 4-star hotels',
            'Private airport & regional transfers',
            'Guided temple & island day tours',
            'Daily breakfast & welcome dinner'
        ],
        1599.00,
        'person',
        'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=1000&q=80',
        true,
        'Most Popular',
        'index.html#packages',
        2
    ),
    (
        'swiss-alpine-explorer',
        'Swiss Alpine Explorer',
        'Switzerland',
        '7 Days / 6 Nights',
        'Travel across dramatic mountain valleys, lakeside towns, and panoramic Alpine rail routes.',
        ARRAY[
            '6 nights in centrally located hotels',
            'Multi-day scenic Swiss rail pass',
            'Guided mountain lake excursion',
            'Daily breakfast & travel support'
        ],
        2199.00,
        'person',
        'https://images.unsplash.com/photo-1659467551787-ddf025992ae7?auto=format&fit=crop&w=1000&q=80',
        false,
        NULL,
        'index.html#packages',
        3
    )
ON CONFLICT (slug) DO UPDATE SET
    name = EXCLUDED.name,
    destination = EXCLUDED.destination,
    duration = EXCLUDED.duration,
    description = EXCLUDED.description,
    highlights = EXCLUDED.highlights,
    price_usd = EXCLUDED.price_usd,
    price_unit = EXCLUDED.price_unit,
    image_url = EXCLUDED.image_url,
    is_featured = EXCLUDED.is_featured,
    badge_text = EXCLUDED.badge_text,
    page_url = EXCLUDED.page_url,
    sort_order = EXCLUDED.sort_order;

-- ============================================================================
-- 6. PROMOTING AN ADMINISTRATOR (RUN MANUALLY IN SUPABASE SQL EDITOR ONLY)
-- ============================================================================
-- Step 1: Create the user via Supabase Dashboard -> Authentication -> Users
--         (or register normally, then verify email).
-- Step 2: Run the statement below with the real admin email address:
--
-- UPDATE public.profiles
-- SET role = 'admin', status = 'active'
-- WHERE lower(email) = lower('admin@your-domain.com');
-- ============================================================================
