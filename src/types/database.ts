// Generado desde las migraciones con npm run db:types.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      call_up_aids: {
        Row: {
          id: string;
          club_id: string;
          call_up_id: string;
          body: string;
          sort_order: number;
          created_at: string;
          lineup_guest_id: string | null;
        };
        Insert: {
          id?: string;
          club_id: string;
          call_up_id: string;
          body: string;
          sort_order?: number;
          created_at?: string;
          lineup_guest_id?: string | null;
        };
        Update: {
          id?: string;
          club_id?: string;
          call_up_id?: string;
          body?: string;
          sort_order?: number;
          created_at?: string;
          lineup_guest_id?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'call_up_aids_club_id_call_up_id_fkey'; columns: ["club_id","call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["club_id","id"]; },
          { foreignKeyName: 'call_up_aids_lineup_guest_id_fkey'; columns: ["lineup_guest_id"]; isOneToOne: false; referencedRelation: 'lineup_guests'; referencedColumns: ["id"]; },
        ];
      };
      call_up_contacts: {
        Row: {
          id: string;
          club_id: string;
          call_up_id: string;
          trial_id: string | null;
          aid_id: string | null;
          phone: string;
        };
        Insert: {
          id?: string;
          club_id: string;
          call_up_id: string;
          trial_id?: string | null;
          aid_id?: string | null;
          phone: string;
        };
        Update: {
          id?: string;
          club_id?: string;
          call_up_id?: string;
          trial_id?: string | null;
          aid_id?: string | null;
          phone?: string;
        };
        Relationships: [
          { foreignKeyName: 'call_up_contacts_aid_id_fkey'; columns: ["aid_id"]; isOneToOne: true; referencedRelation: 'call_up_aids'; referencedColumns: ["id"]; },
          { foreignKeyName: 'call_up_contacts_club_id_call_up_id_fkey'; columns: ["club_id","call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["club_id","id"]; },
          { foreignKeyName: 'call_up_contacts_trial_id_fkey'; columns: ["trial_id"]; isOneToOne: true; referencedRelation: 'call_up_trials'; referencedColumns: ["id"]; },
        ];
      };
      call_up_guest_votes: {
        Row: {
          id: string;
          club_id: string;
          call_up_id: string;
          trial_id: string | null;
          aid_id: string | null;
          available: boolean;
        };
        Insert: {
          id?: string;
          club_id: string;
          call_up_id: string;
          trial_id?: string | null;
          aid_id?: string | null;
          available: boolean;
        };
        Update: {
          id?: string;
          club_id?: string;
          call_up_id?: string;
          trial_id?: string | null;
          aid_id?: string | null;
          available?: boolean;
        };
        Relationships: [
          { foreignKeyName: 'call_up_guest_votes_call_up_id_aid_id_fkey'; columns: ["call_up_id","aid_id"]; isOneToOne: true; referencedRelation: 'call_up_aids'; referencedColumns: ["call_up_id","id"]; },
          { foreignKeyName: 'call_up_guest_votes_call_up_id_trial_id_fkey'; columns: ["call_up_id","trial_id"]; isOneToOne: true; referencedRelation: 'call_up_trials'; referencedColumns: ["call_up_id","id"]; },
          { foreignKeyName: 'call_up_guest_votes_club_id_call_up_id_fkey'; columns: ["club_id","call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["club_id","id"]; },
        ];
      };
      call_up_lineup_draft_votes: {
        Row: {
          draft_id: string;
          user_id: string;
          approved: boolean;
          updated_at: string;
        };
        Insert: {
          draft_id: string;
          user_id: string;
          approved: boolean;
          updated_at?: string;
        };
        Update: {
          draft_id?: string;
          user_id?: string;
          approved?: boolean;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'call_up_lineup_draft_votes_draft_id_fkey'; columns: ["draft_id"]; isOneToOne: false; referencedRelation: 'call_up_lineup_drafts'; referencedColumns: ["id"]; },
          { foreignKeyName: 'call_up_lineup_draft_votes_user_id_fkey'; columns: ["user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      call_up_lineup_drafts: {
        Row: {
          id: string;
          club_id: string;
          call_up_id: string;
          ordinal: number;
          title: string;
          document: Json;
          revision: number;
          created_by: string;
          updated_by: string;
          submitted_at: string | null;
          created_at: string;
          updated_at: string;
          last_suggested_changes: number;
          last_suggested_by: string | null;
          last_suggested_at: string | null;
        };
        Insert: {
          id?: string;
          club_id: string;
          call_up_id: string;
          ordinal: number;
          title: string;
          document: Json;
          revision?: number;
          created_by: string;
          updated_by: string;
          submitted_at?: string | null;
          created_at?: string;
          updated_at?: string;
          last_suggested_changes?: number;
          last_suggested_by?: string | null;
          last_suggested_at?: string | null;
        };
        Update: {
          id?: string;
          club_id?: string;
          call_up_id?: string;
          ordinal?: number;
          title?: string;
          document?: Json;
          revision?: number;
          created_by?: string;
          updated_by?: string;
          submitted_at?: string | null;
          created_at?: string;
          updated_at?: string;
          last_suggested_changes?: number;
          last_suggested_by?: string | null;
          last_suggested_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'call_up_lineup_drafts_call_up_id_fkey'; columns: ["call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["id"]; },
          { foreignKeyName: 'call_up_lineup_drafts_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'call_up_lineup_drafts_created_by_fkey'; columns: ["created_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
          { foreignKeyName: 'call_up_lineup_drafts_last_suggested_by_fkey'; columns: ["last_suggested_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
          { foreignKeyName: 'call_up_lineup_drafts_updated_by_fkey'; columns: ["updated_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      call_up_lineups: {
        Row: {
          call_up_id: string;
          club_id: string;
          draft: Json;
          published: Json | null;
          revision: number;
          updated_at: string;
          published_draft_id: string | null;
          published_by: string | null;
          published_at: string | null;
          historical_snapshot: Json | null;
        };
        Insert: {
          call_up_id: string;
          club_id: string;
          draft: Json;
          published?: Json | null;
          revision?: number;
          updated_at?: string;
          published_draft_id?: string | null;
          published_by?: string | null;
          published_at?: string | null;
          historical_snapshot?: Json | null;
        };
        Update: {
          call_up_id?: string;
          club_id?: string;
          draft?: Json;
          published?: Json | null;
          revision?: number;
          updated_at?: string;
          published_draft_id?: string | null;
          published_by?: string | null;
          published_at?: string | null;
          historical_snapshot?: Json | null;
        };
        Relationships: [
          { foreignKeyName: 'call_up_lineups_call_up_id_fkey'; columns: ["call_up_id"]; isOneToOne: true; referencedRelation: 'call_ups'; referencedColumns: ["id"]; },
          { foreignKeyName: 'call_up_lineups_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'call_up_lineups_published_by_fkey'; columns: ["published_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
          { foreignKeyName: 'call_up_lineups_published_draft_id_fkey'; columns: ["published_draft_id"]; isOneToOne: false; referencedRelation: 'call_up_lineup_drafts'; referencedColumns: ["id"]; },
        ];
      };
      call_up_players: {
        Row: {
          id: string;
          club_id: string;
          call_up_id: string;
          source_player_id: string | null;
          user_id: string | null;
          ea_id_snapshot: string;
          jersey_number_snapshot: number | null;
          position_snapshot: Database['public']['Enums']['player_position'];
          availability: Database['public']['Enums']['availability_status'];
          responded_at: string | null;
          created_at: string;
          updated_at: string;
          category_snapshot: Database['public']['Enums']['roster_category'];
          sort_order_snapshot: number;
          availability_version: number;
          auto_response: boolean;
          decision_locked: boolean;
        };
        Insert: {
          id?: string;
          club_id: string;
          call_up_id: string;
          source_player_id?: string | null;
          user_id?: string | null;
          ea_id_snapshot: string;
          jersey_number_snapshot?: number | null;
          position_snapshot: Database['public']['Enums']['player_position'];
          availability?: Database['public']['Enums']['availability_status'];
          responded_at?: string | null;
          created_at?: string;
          updated_at?: string;
          category_snapshot?: Database['public']['Enums']['roster_category'];
          sort_order_snapshot?: number;
          availability_version?: number;
          auto_response?: boolean;
          decision_locked?: boolean;
        };
        Update: {
          id?: string;
          club_id?: string;
          call_up_id?: string;
          source_player_id?: string | null;
          user_id?: string | null;
          ea_id_snapshot?: string;
          jersey_number_snapshot?: number | null;
          position_snapshot?: Database['public']['Enums']['player_position'];
          availability?: Database['public']['Enums']['availability_status'];
          responded_at?: string | null;
          created_at?: string;
          updated_at?: string;
          category_snapshot?: Database['public']['Enums']['roster_category'];
          sort_order_snapshot?: number;
          availability_version?: number;
          auto_response?: boolean;
          decision_locked?: boolean;
        };
        Relationships: [
          { foreignKeyName: 'call_up_players_club_id_call_up_id_fkey'; columns: ["club_id","call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["club_id","id"]; },
          { foreignKeyName: 'call_up_players_club_id_source_player_id_fkey'; columns: ["club_id","source_player_id"]; isOneToOne: false; referencedRelation: 'players'; referencedColumns: ["club_id","id"]; },
          { foreignKeyName: 'call_up_players_user_id_fkey'; columns: ["user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      call_up_trial_exclusions: {
        Row: {
          club_id: string;
          call_up_id: string;
          source_trial_id: string;
        };
        Insert: {
          club_id: string;
          call_up_id: string;
          source_trial_id: string;
        };
        Update: {
          club_id?: string;
          call_up_id?: string;
          source_trial_id?: string;
        };
        Relationships: [
          { foreignKeyName: 'call_up_trial_exclusions_club_id_call_up_id_fkey'; columns: ["club_id","call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["club_id","id"]; },
          { foreignKeyName: 'call_up_trial_exclusions_club_id_source_trial_id_fkey'; columns: ["club_id","source_trial_id"]; isOneToOne: false; referencedRelation: 'club_trials'; referencedColumns: ["club_id","id"]; },
        ];
      };
      call_up_trial_notes: {
        Row: {
          trial_id: string;
          club_id: string;
          call_up_id: string;
          notes: string;
        };
        Insert: {
          trial_id: string;
          club_id: string;
          call_up_id: string;
          notes: string;
        };
        Update: {
          trial_id?: string;
          club_id?: string;
          call_up_id?: string;
          notes?: string;
        };
        Relationships: [
          { foreignKeyName: 'call_up_trial_notes_club_id_call_up_id_trial_id_fkey'; columns: ["club_id","call_up_id","trial_id"]; isOneToOne: true; referencedRelation: 'call_up_trials'; referencedColumns: ["club_id","call_up_id","id"]; },
        ];
      };
      call_up_trials: {
        Row: {
          id: string;
          club_id: string;
          call_up_id: string;
          source_trial_id: string | null;
          ea_id_snapshot: string;
          jersey_number_snapshot: number | null;
          position_snapshot: string | null;
          notes_snapshot: string | null;
          sort_order_snapshot: number;
          trial_created_at: string;
        };
        Insert: {
          id?: string;
          club_id: string;
          call_up_id: string;
          source_trial_id?: string | null;
          ea_id_snapshot: string;
          jersey_number_snapshot?: number | null;
          position_snapshot?: string | null;
          notes_snapshot?: string | null;
          sort_order_snapshot: number;
          trial_created_at: string;
        };
        Update: {
          id?: string;
          club_id?: string;
          call_up_id?: string;
          source_trial_id?: string | null;
          ea_id_snapshot?: string;
          jersey_number_snapshot?: number | null;
          position_snapshot?: string | null;
          notes_snapshot?: string | null;
          sort_order_snapshot?: number;
          trial_created_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'call_up_trials_club_id_call_up_id_fkey'; columns: ["club_id","call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["club_id","id"]; },
          { foreignKeyName: 'call_up_trials_club_id_source_trial_id_fkey'; columns: ["club_id","source_trial_id"]; isOneToOne: false; referencedRelation: 'club_trials'; referencedColumns: ["club_id","id"]; },
        ];
      };
      call_ups: {
        Row: {
          id: string;
          club_id: string;
          starts_at: string;
          local_date: string;
          timezone: string;
          status: Database['public']['Enums']['call_up_status'];
          created_by: string | null;
          created_at: string;
          updated_at: string;
          last_notice_at: string | null;
          status_version: number;
          closes_at: string | null;
          evaluation_at: string | null;
          ends_at: string;
        };
        Insert: {
          id?: string;
          club_id: string;
          starts_at: string;
          local_date: string;
          timezone: string;
          status?: Database['public']['Enums']['call_up_status'];
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          last_notice_at?: string | null;
          status_version?: number;
          closes_at?: string | null;
          evaluation_at?: string | null;
          ends_at: string;
        };
        Update: {
          id?: string;
          club_id?: string;
          starts_at?: string;
          local_date?: string;
          timezone?: string;
          status?: Database['public']['Enums']['call_up_status'];
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          last_notice_at?: string | null;
          status_version?: number;
          closes_at?: string | null;
          evaluation_at?: string | null;
          ends_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'call_ups_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'call_ups_created_by_fkey'; columns: ["created_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      club_decision_locks: {
        Row: {
          club_id: string;
          user_id: string;
          availability: Database['public']['Enums']['availability_status'];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          club_id: string;
          user_id: string;
          availability: Database['public']['Enums']['availability_status'];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          club_id?: string;
          user_id?: string;
          availability?: Database['public']['Enums']['availability_status'];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'club_decision_locks_club_id_user_id_fkey'; columns: ["club_id","user_id"]; isOneToOne: true; referencedRelation: 'club_members'; referencedColumns: ["club_id","user_id"]; },
        ];
      };
      club_directory: {
        Row: {
          club_id: string;
          name: string;
          description: string | null;
          crest_path: string | null;
        };
        Insert: {
          club_id: string;
          name: string;
          description?: string | null;
          crest_path?: string | null;
        };
        Update: {
          club_id?: string;
          name?: string;
          description?: string | null;
          crest_path?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'club_directory_club_id_fkey'; columns: ["club_id"]; isOneToOne: true; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
        ];
      };
      club_ea_links: {
        Row: {
          club_id: string;
          ea_club_id: string;
          ea_name: string;
          platform: string;
          linked_by: string | null;
          linked_at: string;
          updated_at: string;
        };
        Insert: {
          club_id: string;
          ea_club_id: string;
          ea_name: string;
          platform: string;
          linked_by?: string | null;
          linked_at?: string;
          updated_at?: string;
        };
        Update: {
          club_id?: string;
          ea_club_id?: string;
          ea_name?: string;
          platform?: string;
          linked_by?: string | null;
          linked_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'club_ea_links_club_id_fkey'; columns: ["club_id"]; isOneToOne: true; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'club_ea_links_linked_by_fkey'; columns: ["linked_by"]; isOneToOne: false; referencedRelation: 'users'; referencedColumns: ["id"]; },
        ];
      };
      club_feature_entitlements: {
        Row: {
          club_id: string;
          lineup_premium_until: string | null;
          updated_at: string;
          club_activated_at: string | null;
        };
        Insert: {
          club_id: string;
          lineup_premium_until?: string | null;
          updated_at?: string;
          club_activated_at?: string | null;
        };
        Update: {
          club_id?: string;
          lineup_premium_until?: string | null;
          updated_at?: string;
          club_activated_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'club_feature_entitlements_club_id_fkey'; columns: ["club_id"]; isOneToOne: true; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
        ];
      };
      club_invitations: {
        Row: {
          id: string;
          club_id: string;
          token_hash: string;
          expires_at: string;
          revoked_at: string | null;
          max_uses: number;
          uses: number;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          club_id: string;
          token_hash: string;
          expires_at: string;
          revoked_at?: string | null;
          max_uses?: number;
          uses?: number;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          club_id?: string;
          token_hash?: string;
          expires_at?: string;
          revoked_at?: string | null;
          max_uses?: number;
          uses?: number;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'club_invitations_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'club_invitations_created_by_fkey'; columns: ["created_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      club_lineup_accesses: {
        Row: {
          call_up_id: string;
          club_id: string;
          activated_at: string;
          activated_by: string | null;
        };
        Insert: {
          call_up_id: string;
          club_id: string;
          activated_at?: string;
          activated_by?: string | null;
        };
        Update: {
          call_up_id?: string;
          club_id?: string;
          activated_at?: string;
          activated_by?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'club_lineup_accesses_activated_by_fkey'; columns: ["activated_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
          { foreignKeyName: 'club_lineup_accesses_call_up_id_fkey'; columns: ["call_up_id"]; isOneToOne: true; referencedRelation: 'call_ups'; referencedColumns: ["id"]; },
          { foreignKeyName: 'club_lineup_accesses_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
        ];
      };
      club_lineup_preferences: {
        Row: {
          club_id: string;
          custom_formation: string | null;
          custom_slots: Json | null;
          updated_at: string;
          player_color: string;
          jersey_color: string;
          position_locked: boolean;
          goalkeeper_color: string;
        };
        Insert: {
          club_id: string;
          custom_formation?: string | null;
          custom_slots?: Json | null;
          updated_at?: string;
          player_color?: string;
          jersey_color?: string;
          position_locked?: boolean;
          goalkeeper_color?: string;
        };
        Update: {
          club_id?: string;
          custom_formation?: string | null;
          custom_slots?: Json | null;
          updated_at?: string;
          player_color?: string;
          jersey_color?: string;
          position_locked?: boolean;
          goalkeeper_color?: string;
        };
        Relationships: [
          { foreignKeyName: 'club_lineup_preferences_club_id_fkey'; columns: ["club_id"]; isOneToOne: true; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
        ];
      };
      club_members: {
        Row: {
          id: string;
          club_id: string;
          user_id: string;
          role: Database['public']['Enums']['club_role'];
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          club_id: string;
          user_id: string;
          role?: Database['public']['Enums']['club_role'];
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          club_id?: string;
          user_id?: string;
          role?: Database['public']['Enums']['club_role'];
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'club_members_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'club_members_user_id_fkey'; columns: ["user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      club_purchase_intents: {
        Row: {
          id: string;
          club_id: string;
          user_id: string;
          kind: Database['public']['Enums']['club_billing_kind'];
          product_id: string;
          created_at: string;
          expires_at: string;
          completed_at: string | null;
        };
        Insert: {
          id?: string;
          club_id: string;
          user_id: string;
          kind: Database['public']['Enums']['club_billing_kind'];
          product_id: string;
          created_at?: string;
          expires_at?: string;
          completed_at?: string | null;
        };
        Update: {
          id?: string;
          club_id?: string;
          user_id?: string;
          kind?: Database['public']['Enums']['club_billing_kind'];
          product_id?: string;
          created_at?: string;
          expires_at?: string;
          completed_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'club_purchase_intents_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'club_purchase_intents_user_id_fkey'; columns: ["user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      club_store_purchases: {
        Row: {
          store: string;
          original_transaction_id: string;
          club_id: string;
          purchaser_user_id: string | null;
          kind: Database['public']['Enums']['club_billing_kind'];
          product_id: string;
          expires_at: string | null;
          revoked_at: string | null;
          last_event_at: string;
        };
        Insert: {
          store: string;
          original_transaction_id: string;
          club_id: string;
          purchaser_user_id?: string | null;
          kind: Database['public']['Enums']['club_billing_kind'];
          product_id: string;
          expires_at?: string | null;
          revoked_at?: string | null;
          last_event_at?: string;
        };
        Update: {
          store?: string;
          original_transaction_id?: string;
          club_id?: string;
          purchaser_user_id?: string | null;
          kind?: Database['public']['Enums']['club_billing_kind'];
          product_id?: string;
          expires_at?: string | null;
          revoked_at?: string | null;
          last_event_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'club_store_purchases_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'club_store_purchases_purchaser_user_id_fkey'; columns: ["purchaser_user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      club_trial_claims: {
        Row: {
          user_id: string;
          first_club_id: string | null;
          claimed_at: string;
          expires_at: string;
        };
        Insert: {
          user_id: string;
          first_club_id?: string | null;
          claimed_at?: string;
          expires_at: string;
        };
        Update: {
          user_id?: string;
          first_club_id?: string | null;
          claimed_at?: string;
          expires_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'club_trial_claims_first_club_id_fkey'; columns: ["first_club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'club_trial_claims_user_id_fkey'; columns: ["user_id"]; isOneToOne: true; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      club_trial_contacts: {
        Row: {
          trial_id: string;
          club_id: string;
          phone: string;
        };
        Insert: {
          trial_id: string;
          club_id: string;
          phone: string;
        };
        Update: {
          trial_id?: string;
          club_id?: string;
          phone?: string;
        };
        Relationships: [
          { foreignKeyName: 'club_trial_contacts_club_id_trial_id_fkey'; columns: ["club_id","trial_id"]; isOneToOne: true; referencedRelation: 'club_trials'; referencedColumns: ["club_id","id"]; },
        ];
      };
      club_trial_notes: {
        Row: {
          trial_id: string;
          club_id: string;
          notes: string;
        };
        Insert: {
          trial_id: string;
          club_id: string;
          notes: string;
        };
        Update: {
          trial_id?: string;
          club_id?: string;
          notes?: string;
        };
        Relationships: [
          { foreignKeyName: 'club_trial_notes_club_id_trial_id_fkey'; columns: ["club_id","trial_id"]; isOneToOne: true; referencedRelation: 'club_trials'; referencedColumns: ["club_id","id"]; },
        ];
      };
      club_trials: {
        Row: {
          id: string;
          club_id: string;
          ea_id: string;
          jersey_number: number | null;
          position: string | null;
          notes: string | null;
          sort_order: number;
          status: Database['public']['Enums']['trial_status'];
          player_id: string | null;
          created_at: string;
          incorporated_at: string | null;
          resolved_at: string | null;
          scheduled_on: string | null;
        };
        Insert: {
          id?: string;
          club_id: string;
          ea_id: string;
          jersey_number?: number | null;
          position?: string | null;
          notes?: string | null;
          sort_order?: number;
          status?: Database['public']['Enums']['trial_status'];
          player_id?: string | null;
          created_at?: string;
          incorporated_at?: string | null;
          resolved_at?: string | null;
          scheduled_on?: string | null;
        };
        Update: {
          id?: string;
          club_id?: string;
          ea_id?: string;
          jersey_number?: number | null;
          position?: string | null;
          notes?: string | null;
          sort_order?: number;
          status?: Database['public']['Enums']['trial_status'];
          player_id?: string | null;
          created_at?: string;
          incorporated_at?: string | null;
          resolved_at?: string | null;
          scheduled_on?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'club_trials_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'club_trials_club_id_player_id_fkey'; columns: ["club_id","player_id"]; isOneToOne: false; referencedRelation: 'players'; referencedColumns: ["club_id","id"]; },
        ];
      };
      clubs: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          timezone: string;
          is_public: boolean;
          created_by: string | null;
          created_at: string;
          reminder_minutes: number | null;
          crest_path: string | null;
          ratings_visibility: string;
          trial_ends_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          timezone?: string;
          is_public?: boolean;
          created_by?: string | null;
          created_at?: string;
          reminder_minutes?: number | null;
          crest_path?: string | null;
          ratings_visibility?: string;
          trial_ends_at: string;
        };
        Update: {
          id?: string;
          name?: string;
          description?: string | null;
          timezone?: string;
          is_public?: boolean;
          created_by?: string | null;
          created_at?: string;
          reminder_minutes?: number | null;
          crest_path?: string | null;
          ratings_visibility?: string;
          trial_ends_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'clubs_created_by_fkey'; columns: ["created_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      join_requests: {
        Row: {
          id: string;
          club_id: string;
          user_id: string;
          status: Database['public']['Enums']['join_request_status'];
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          club_name_snapshot: string;
        };
        Insert: {
          id?: string;
          club_id: string;
          user_id: string;
          status?: Database['public']['Enums']['join_request_status'];
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          club_name_snapshot?: string;
        };
        Update: {
          id?: string;
          club_id?: string;
          user_id?: string;
          status?: Database['public']['Enums']['join_request_status'];
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          club_name_snapshot?: string;
        };
        Relationships: [
          { foreignKeyName: 'join_requests_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'join_requests_decided_by_fkey'; columns: ["decided_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
          { foreignKeyName: 'join_requests_user_id_fkey'; columns: ["user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      lineup_draft_instructions: {
        Row: {
          draft_id: string;
          player_id: string;
          body: string;
          updated_by: string | null;
        };
        Insert: {
          draft_id: string;
          player_id: string;
          body: string;
          updated_by?: string | null;
        };
        Update: {
          draft_id?: string;
          player_id?: string;
          body?: string;
          updated_by?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'lineup_draft_instructions_draft_id_fkey'; columns: ["draft_id"]; isOneToOne: false; referencedRelation: 'call_up_lineup_drafts'; referencedColumns: ["id"]; },
          { foreignKeyName: 'lineup_draft_instructions_player_id_fkey'; columns: ["player_id"]; isOneToOne: false; referencedRelation: 'players'; referencedColumns: ["id"]; },
          { foreignKeyName: 'lineup_draft_instructions_updated_by_fkey'; columns: ["updated_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      lineup_guest_calls: {
        Row: {
          guest_id: string;
          call_up_id: string;
        };
        Insert: {
          guest_id: string;
          call_up_id: string;
        };
        Update: {
          guest_id?: string;
          call_up_id?: string;
        };
        Relationships: [
          { foreignKeyName: 'lineup_guest_calls_call_up_id_fkey'; columns: ["call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["id"]; },
          { foreignKeyName: 'lineup_guest_calls_guest_id_fkey'; columns: ["guest_id"]; isOneToOne: false; referencedRelation: 'lineup_guests'; referencedColumns: ["id"]; },
        ];
      };
      lineup_guests: {
        Row: {
          id: string;
          club_id: string;
          call_up_id: string | null;
          kind: string;
          name: string;
          retained: boolean;
          source_trial_id: string | null;
          trial_id: string | null;
          aid_id: string | null;
          notes: string | null;
          phone: string | null;
        };
        Insert: {
          id?: string;
          club_id: string;
          call_up_id?: string | null;
          kind: string;
          name: string;
          retained?: boolean;
          source_trial_id?: string | null;
          trial_id?: string | null;
          aid_id?: string | null;
          notes?: string | null;
          phone?: string | null;
        };
        Update: {
          id?: string;
          club_id?: string;
          call_up_id?: string | null;
          kind?: string;
          name?: string;
          retained?: boolean;
          source_trial_id?: string | null;
          trial_id?: string | null;
          aid_id?: string | null;
          notes?: string | null;
          phone?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'lineup_guests_aid_id_fkey'; columns: ["aid_id"]; isOneToOne: false; referencedRelation: 'call_up_aids'; referencedColumns: ["id"]; },
          { foreignKeyName: 'lineup_guests_call_up_id_fkey'; columns: ["call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["id"]; },
          { foreignKeyName: 'lineup_guests_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'lineup_guests_source_trial_id_fkey'; columns: ["source_trial_id"]; isOneToOne: false; referencedRelation: 'club_trials'; referencedColumns: ["id"]; },
          { foreignKeyName: 'lineup_guests_trial_id_fkey'; columns: ["trial_id"]; isOneToOne: false; referencedRelation: 'call_up_trials'; referencedColumns: ["id"]; },
        ];
      };
      lineup_instructions: {
        Row: {
          id: string;
          call_up_id: string;
          club_id: string;
          player_id: string;
          recipient_user_id: string | null;
          player_name: string;
          body: string;
          captain_name: string;
          published_at: string;
        };
        Insert: {
          id?: string;
          call_up_id: string;
          club_id: string;
          player_id: string;
          recipient_user_id?: string | null;
          player_name: string;
          body: string;
          captain_name: string;
          published_at?: string;
        };
        Update: {
          id?: string;
          call_up_id?: string;
          club_id?: string;
          player_id?: string;
          recipient_user_id?: string | null;
          player_name?: string;
          body?: string;
          captain_name?: string;
          published_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'lineup_instructions_call_up_id_fkey'; columns: ["call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["id"]; },
          { foreignKeyName: 'lineup_instructions_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'lineup_instructions_player_id_fkey'; columns: ["player_id"]; isOneToOne: false; referencedRelation: 'players'; referencedColumns: ["id"]; },
          { foreignKeyName: 'lineup_instructions_recipient_user_id_fkey'; columns: ["recipient_user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      notification_preferences: {
        Row: {
          user_id: string;
          vote_notifications: boolean;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          vote_notifications?: boolean;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          vote_notifications?: boolean;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'notification_preferences_user_id_fkey'; columns: ["user_id"]; isOneToOne: true; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      player_incidents: {
        Row: {
          id: string;
          club_id: string;
          call_up_id: string | null;
          call_up_player_id: string | null;
          player_id: string | null;
          player_name: string;
          match_starts_at: string;
          match_timezone: string;
          kind: string;
          note: string;
          recorded_by: string | null;
          captain_name: string;
          created_at: string;
          expires_at: string;
        };
        Insert: {
          id?: string;
          club_id: string;
          call_up_id?: string | null;
          call_up_player_id?: string | null;
          player_id?: string | null;
          player_name: string;
          match_starts_at: string;
          match_timezone: string;
          kind: string;
          note?: string;
          recorded_by?: string | null;
          captain_name: string;
          created_at?: string;
          expires_at?: string;
        };
        Update: {
          id?: string;
          club_id?: string;
          call_up_id?: string | null;
          call_up_player_id?: string | null;
          player_id?: string | null;
          player_name?: string;
          match_starts_at?: string;
          match_timezone?: string;
          kind?: string;
          note?: string;
          recorded_by?: string | null;
          captain_name?: string;
          created_at?: string;
          expires_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'player_incidents_call_up_id_fkey'; columns: ["call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["id"]; },
          { foreignKeyName: 'player_incidents_call_up_player_id_fkey'; columns: ["call_up_player_id"]; isOneToOne: false; referencedRelation: 'call_up_players'; referencedColumns: ["id"]; },
          { foreignKeyName: 'player_incidents_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'player_incidents_player_id_fkey'; columns: ["player_id"]; isOneToOne: false; referencedRelation: 'players'; referencedColumns: ["id"]; },
          { foreignKeyName: 'player_incidents_recorded_by_fkey'; columns: ["recorded_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      player_link_requests: {
        Row: {
          club_id: string;
          user_id: string;
          player_id: string;
          status: string;
          created_at: string;
        };
        Insert: {
          club_id: string;
          user_id: string;
          player_id: string;
          status?: string;
          created_at?: string;
        };
        Update: {
          club_id?: string;
          user_id?: string;
          player_id?: string;
          status?: string;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'player_link_requests_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'player_link_requests_player_id_fkey'; columns: ["player_id"]; isOneToOne: false; referencedRelation: 'players'; referencedColumns: ["id"]; },
          { foreignKeyName: 'player_link_requests_user_id_fkey'; columns: ["user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      player_ratings: {
        Row: {
          call_up_player_id: string;
          club_id: string;
          call_up_id: string;
          player_id: string;
          player_name: string;
          score: number | null;
          not_selected: boolean;
          rated_by: string | null;
          updated_at: string;
        };
        Insert: {
          call_up_player_id: string;
          club_id: string;
          call_up_id: string;
          player_id: string;
          player_name: string;
          score?: number | null;
          not_selected?: boolean;
          rated_by?: string | null;
          updated_at?: string;
        };
        Update: {
          call_up_player_id?: string;
          club_id?: string;
          call_up_id?: string;
          player_id?: string;
          player_name?: string;
          score?: number | null;
          not_selected?: boolean;
          rated_by?: string | null;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'player_ratings_club_id_call_up_id_call_up_player_id_fkey'; columns: ["club_id","call_up_id","call_up_player_id"]; isOneToOne: true; referencedRelation: 'call_up_players'; referencedColumns: ["club_id","call_up_id","id"]; },
          { foreignKeyName: 'player_ratings_rated_by_fkey'; columns: ["rated_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      players: {
        Row: {
          id: string;
          club_id: string;
          ea_id: string;
          jersey_number: number | null;
          position: Database['public']['Enums']['player_position'];
          user_id: string | null;
          is_active: boolean;
          created_at: string;
          category: Database['public']['Enums']['roster_category'];
          sort_order: number;
          nickname: string | null;
          account_link_version: string;
        };
        Insert: {
          id?: string;
          club_id: string;
          ea_id: string;
          jersey_number?: number | null;
          position?: Database['public']['Enums']['player_position'];
          user_id?: string | null;
          is_active?: boolean;
          created_at?: string;
          category: Database['public']['Enums']['roster_category'];
          sort_order?: number;
          nickname?: string | null;
          account_link_version?: string;
        };
        Update: {
          id?: string;
          club_id?: string;
          ea_id?: string;
          jersey_number?: number | null;
          position?: Database['public']['Enums']['player_position'];
          user_id?: string | null;
          is_active?: boolean;
          created_at?: string;
          category?: Database['public']['Enums']['roster_category'];
          sort_order?: number;
          nickname?: string | null;
          account_link_version?: string;
        };
        Relationships: [
          { foreignKeyName: 'players_club_id_fkey'; columns: ["club_id"]; isOneToOne: false; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'players_club_id_user_id_fkey'; columns: ["club_id","user_id"]; isOneToOne: true; referencedRelation: 'club_members'; referencedColumns: ["club_id","user_id"]; },
        ];
      };
      profile_avatars: {
        Row: {
          user_id: string;
          jpeg_base64: string;
          detail_jpeg_base64: string | null;
        };
        Insert: {
          user_id: string;
          jpeg_base64: string;
          detail_jpeg_base64?: string | null;
        };
        Update: {
          user_id?: string;
          jpeg_base64?: string;
          detail_jpeg_base64?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'profile_avatars_user_id_fkey'; columns: ["user_id"]; isOneToOne: true; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      profiles: {
        Row: {
          id: string;
          username: string;
          created_at: string;
          preferred_language: string | null;
        };
        Insert: {
          id: string;
          username: string;
          created_at?: string;
          preferred_language?: string | null;
        };
        Update: {
          id?: string;
          username?: string;
          created_at?: string;
          preferred_language?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'profiles_id_fkey'; columns: ["id"]; isOneToOne: true; referencedRelation: 'users'; referencedColumns: ["id"]; },
        ];
      };
      push_deliveries: {
        Row: {
          id: string;
          event_id: string;
          club_id: string;
          device_id: string | null;
          user_id: string | null;
          token_snapshot: string;
          state: string;
          claimed_at: string | null;
          ticket_id: string | null;
          created_at: string;
          can_vote: boolean;
        };
        Insert: {
          id?: string;
          event_id: string;
          club_id: string;
          device_id?: string | null;
          user_id?: string | null;
          token_snapshot: string;
          state?: string;
          claimed_at?: string | null;
          ticket_id?: string | null;
          created_at?: string;
          can_vote?: boolean;
        };
        Update: {
          id?: string;
          event_id?: string;
          club_id?: string;
          device_id?: string | null;
          user_id?: string | null;
          token_snapshot?: string;
          state?: string;
          claimed_at?: string | null;
          ticket_id?: string | null;
          created_at?: string;
          can_vote?: boolean;
        };
        Relationships: [
          { foreignKeyName: 'push_deliveries_device_id_fkey'; columns: ["device_id"]; isOneToOne: false; referencedRelation: 'push_devices'; referencedColumns: ["device_id"]; },
          { foreignKeyName: 'push_deliveries_event_id_club_id_fkey'; columns: ["event_id","club_id"]; isOneToOne: false; referencedRelation: 'push_events'; referencedColumns: ["id","club_id"]; },
          { foreignKeyName: 'push_deliveries_user_id_fkey'; columns: ["user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      push_devices: {
        Row: {
          device_id: string;
          user_id: string | null;
          expo_push_token: string | null;
          platform: string;
          is_active: boolean;
          updated_at: string;
        };
        Insert: {
          device_id: string;
          user_id?: string | null;
          expo_push_token?: string | null;
          platform: string;
          is_active?: boolean;
          updated_at?: string;
        };
        Update: {
          device_id?: string;
          user_id?: string | null;
          expo_push_token?: string | null;
          platform?: string;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'push_devices_user_id_fkey'; columns: ["user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
      push_events: {
        Row: {
          id: string;
          club_id: string;
          call_up_id: string | null;
          event_key: string;
          kind: string;
          created_at: string;
          scheduled_start: string | null;
          reminder_minutes: number | null;
          notice_at: string | null;
          actor_user_id: string | null;
          actor_ea_id: string | null;
          vote_availability: Database['public']['Enums']['availability_status'] | null;
          call_status_version: number | null;
          evaluation_at: string | null;
          admission_request_id: string | null;
          recipient_user_id: string | null;
          club_name_snapshot: string | null;
          lineup_draft_id: string | null;
          lineup_draft_title: string | null;
          lineup_instruction_id: string | null;
          trial_id: string | null;
          trial_scheduled_on: string | null;
        };
        Insert: {
          id?: string;
          club_id: string;
          call_up_id?: string | null;
          event_key: string;
          kind: string;
          created_at?: string;
          scheduled_start?: string | null;
          reminder_minutes?: number | null;
          notice_at?: string | null;
          actor_user_id?: string | null;
          actor_ea_id?: string | null;
          vote_availability?: Database['public']['Enums']['availability_status'] | null;
          call_status_version?: number | null;
          evaluation_at?: string | null;
          admission_request_id?: string | null;
          recipient_user_id?: string | null;
          club_name_snapshot?: string | null;
          lineup_draft_id?: string | null;
          lineup_draft_title?: string | null;
          lineup_instruction_id?: string | null;
          trial_id?: string | null;
          trial_scheduled_on?: string | null;
        };
        Update: {
          id?: string;
          club_id?: string;
          call_up_id?: string | null;
          event_key?: string;
          kind?: string;
          created_at?: string;
          scheduled_start?: string | null;
          reminder_minutes?: number | null;
          notice_at?: string | null;
          actor_user_id?: string | null;
          actor_ea_id?: string | null;
          vote_availability?: Database['public']['Enums']['availability_status'] | null;
          call_status_version?: number | null;
          evaluation_at?: string | null;
          admission_request_id?: string | null;
          recipient_user_id?: string | null;
          club_name_snapshot?: string | null;
          lineup_draft_id?: string | null;
          lineup_draft_title?: string | null;
          lineup_instruction_id?: string | null;
          trial_id?: string | null;
          trial_scheduled_on?: string | null;
        };
        Relationships: [
          { foreignKeyName: 'push_events_actor_user_id_fkey'; columns: ["actor_user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
          { foreignKeyName: 'push_events_admission_request_id_fkey'; columns: ["admission_request_id"]; isOneToOne: false; referencedRelation: 'join_requests'; referencedColumns: ["id"]; },
          { foreignKeyName: 'push_events_club_id_call_up_id_fkey'; columns: ["club_id","call_up_id"]; isOneToOne: false; referencedRelation: 'call_ups'; referencedColumns: ["club_id","id"]; },
          { foreignKeyName: 'push_events_lineup_draft_id_fkey'; columns: ["lineup_draft_id"]; isOneToOne: false; referencedRelation: 'call_up_lineup_drafts'; referencedColumns: ["id"]; },
          { foreignKeyName: 'push_events_recipient_user_id_fkey'; columns: ["recipient_user_id"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
          { foreignKeyName: 'push_events_trial_club_fkey'; columns: ["club_id","trial_id"]; isOneToOne: false; referencedRelation: 'club_trials'; referencedColumns: ["club_id","id"]; },
        ];
      };
      recurring_call_ups: {
        Row: {
          id: string;
          club_id: string;
          created_by: string | null;
          timezone: string;
          weekdays: number[];
          start_time: string;
          end_time: string;
          notice_time: string | null;
          closing_time: string | null;
          ratings_enabled: boolean;
          next_date: string;
          enabled: boolean;
          last_error: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          club_id: string;
          created_by?: string | null;
          timezone: string;
          weekdays: number[];
          start_time: string;
          end_time: string;
          notice_time?: string | null;
          closing_time?: string | null;
          ratings_enabled: boolean;
          next_date: string;
          enabled?: boolean;
          last_error?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          club_id?: string;
          created_by?: string | null;
          timezone?: string;
          weekdays?: number[];
          start_time?: string;
          end_time?: string;
          notice_time?: string | null;
          closing_time?: string | null;
          ratings_enabled?: boolean;
          next_date?: string;
          enabled?: boolean;
          last_error?: string | null;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: 'recurring_call_ups_club_id_fkey'; columns: ["club_id"]; isOneToOne: true; referencedRelation: 'clubs'; referencedColumns: ["id"]; },
          { foreignKeyName: 'recurring_call_ups_created_by_fkey'; columns: ["created_by"]; isOneToOne: false; referencedRelation: 'profiles'; referencedColumns: ["id"]; },
        ];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      account_deletion_blockers: {
        Args: Record<string, never>;
        Returns: { club_id: string; club_name: string }[];
      };
      activate_lineup_access: {
        Args: {
          p_call_id: string;
        };
        Returns: Json;
      };
      add_call_up_trial: {
        Args: {
          p_call_up_id: string;
          p_name: string;
          p_notes?: string;
        };
        Returns: Database['public']['Tables']['call_up_trials']['Row'][];
      };
      add_call_up_trial_with_contact: {
        Args: {
          p_call_up_id: string;
          p_name: string;
          p_phone?: string;
        };
        Returns: Database['public']['Tables']['call_up_trials']['Row'][];
      };
      add_lineup_guest: {
        Args: {
          p_call_id: string;
          p_kind: string;
          p_name: string;
          p_notes: string;
          p_phone: string;
          p_retain: boolean;
        };
        Returns: string;
      };
      add_or_restore_player: {
        Args: {
          p_club_id: string;
          p_ea_id: string;
          p_category: Database['public']['Enums']['roster_category'];
          p_jersey_number?: number;
        };
        Returns: Database['public']['Tables']['players']['Row'][];
      };
      apply_revenuecat_event: {
        Args: {
          p_app_user_id: string;
          p_original_app_user_id: string;
          p_product_id: string;
          p_original_transaction_id: string;
          p_store: string;
          p_event_type: string;
          p_expiration_at?: string;
        };
        Returns: Json;
      };
      autosave_lineup_workspace: {
        Args: {
          p_call_id: string;
          p_draft_id: string;
          p_token: string;
          p_revision: number;
          p_document: Json;
          p_instructions: Json;
        };
        Returns: Json;
      };
      begin_club_purchase: {
        Args: {
          p_club_id: string;
          p_product_id: string;
        };
        Returns: string;
      };
      begin_twitch_identity_link: {
        Args: {
          p_club: string;
          p_user: string;
        };
        Returns: string;
      };
      change_my_ea_id: {
        Args: {
          p_current_ea_id: string;
          p_new_ea_id: string;
        };
        Returns: string;
      };
      claim_chronicle_ai: {
        Args: Record<string, never>;
        Returns: Json;
      };
      claim_ea_history_sync: {
        Args: {
          p_limit?: number;
        };
        Returns: { period_id: string; club_id: string; ea_club_id: string; platform: string; began_at: string; lease_id: string }[];
      };
      claim_push_deliveries: {
        Args: {
          p_event_id: string;
          p_limit?: number;
        };
        Returns: Database['public']['Tables']['push_deliveries']['Row'][];
      };
      claim_transferplay_relay_sync: {
        Args: Record<string, never>;
        Returns: Json;
      };
      claim_twitch_archive_discovery: {
        Args: {
          p_club: string;
        };
        Returns: Json;
      };
      claim_twitch_identity_link: {
        Args: {
          p_state: string;
        };
        Returns: Json;
      };
      complete_player_onboarding: {
        Args: {
          p_club_id: string;
          p_jersey: number;
          p_category: Database['public']['Enums']['roster_category'];
          p_nickname: string;
        };
        Returns: string;
      };
      create_call_up: {
        Args: {
          p_club_id: string;
          p_starts_at: string;
          p_status?: Database['public']['Enums']['call_up_status'];
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      create_call_up_with_end: {
        Args: {
          p_club_id: string;
          p_starts_at: string;
          p_ends_at?: string;
          p_last_notice_at?: string;
          p_status?: Database['public']['Enums']['call_up_status'];
          p_closes_at?: string;
          p_ratings_enabled?: boolean;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      create_call_up_with_evaluation: {
        Args: {
          p_club_id: string;
          p_starts_at: string;
          p_last_notice_at?: string;
          p_status?: Database['public']['Enums']['call_up_status'];
          p_closes_at?: string;
          p_evaluation_at?: string;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      create_call_up_with_notice: {
        Args: {
          p_club_id: string;
          p_starts_at: string;
          p_last_notice_at?: string;
          p_status?: Database['public']['Enums']['call_up_status'];
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      create_call_up_with_schedule: {
        Args: {
          p_club_id: string;
          p_starts_at: string;
          p_last_notice_at?: string;
          p_status?: Database['public']['Enums']['call_up_status'];
          p_closes_at?: string;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      create_club: {
        Args: {
          p_name: string;
          p_description?: string;
          p_timezone?: string;
          p_is_public?: boolean;
        };
        Returns: Database['public']['Tables']['clubs']['Row'][];
      };
      create_club_invitation: {
        Args: {
          p_club_id: string;
          p_expires_at: string;
          p_max_uses?: number;
        };
        Returns: { id: string; token: string; expires_at: string }[];
      };
      create_invitation_for_hours: {
        Args: {
          p_club_id: string;
          p_hours: number;
          p_max_uses?: number;
        };
        Returns: { id: string; token: string; expires_at: string }[];
      };
      create_my_player: {
        Args: {
          p_club_id: string;
          p_category: Database['public']['Enums']['roster_category'];
          p_jersey_number?: number;
        };
        Returns: Database['public']['Tables']['players']['Row'][];
      };
      create_recurring_call_up: {
        Args: {
          p_club_id: string;
          p_first_date: string;
          p_weekdays: number[];
          p_start_time: string;
          p_end_time: string;
          p_notice_time?: string;
          p_closing_time?: string;
          p_ratings_enabled?: boolean;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      deactivate_push_device: {
        Args: {
          p_device_id: string;
          p_unlink?: boolean;
        };
        Returns: undefined;
      };
      delete_cancelled_call_up: {
        Args: {
          p_call_up_id: string;
          p_expected_version: number;
        };
        Returns: undefined;
      };
      delete_club: {
        Args: {
          p_club_id: string;
        };
        Returns: undefined;
      };
      delete_lineup_draft: {
        Args: {
          p_draft_id: string;
        };
        Returns: undefined;
      };
      delete_lineup_instruction: {
        Args: {
          p_instruction_id: string;
        };
        Returns: undefined;
      };
      delete_lineup_preference: {
        Args: {
          p_club_id: string;
        };
        Returns: undefined;
      };
      delete_my_account: {
        Args: {
          p_confirmation: string;
        };
        Returns: undefined;
      };
      delete_player_incident: {
        Args: {
          p_incident_id: string;
        };
        Returns: undefined;
      };
      delete_trial_history: {
        Args: {
          p_trial_id: string;
        };
        Returns: undefined;
      };
      edit_lineup_workspace: {
        Args: {
          p_call_id: string;
          p_draft_id: string;
          p_token?: string;
          p_seed_document?: Json;
        };
        Returns: Json;
      };
      finish_chronicle_ai: {
        Args: {
          p_token: string;
          p_state: string;
          p_draft?: Json;
        };
        Returns: boolean;
      };
      finish_push_delivery: {
        Args: {
          p_delivery_id: string;
          p_state: string;
          p_ticket_id?: string;
        };
        Returns: undefined;
      };
      finish_twitch_archive_discovery: {
        Args: {
          p_token: string;
          p_outcome: string;
          p_candidates: Json;
        };
        Returns: boolean;
      };
      finish_twitch_identity_link: {
        Args: {
          p_state: string;
          p_twitch_id: string;
          p_login: string;
        };
        Returns: boolean;
      };
      get_call_up_player_totals: {
        Args: {
          p_club_id: string;
        };
        Returns: { player_id: string; player_name: string; total_call_ups: number; available_count: number; unavailable_count: number; backup_count: number; unanswered_count: number; pending_non_backup_count: number; substitute_count: number; longest_unavailable_streak: number; average_response_seconds: number }[];
      };
      get_player_performance: {
        Args: {
          p_club_id: string;
          p_period?: string;
        };
        Returns: { player_id: string; player_name: string; average_score: number; rated_matches: number; not_selected_matches: number; last_match_at: string }[];
      };
      get_player_rating_history: {
        Args: {
          p_club_id: string;
          p_player_id: string;
        };
        Returns: { call_up_id: string; starts_at: string; timezone: string; score: number; not_selected: boolean; updated_at: string }[];
      };
      import_players: {
        Args: {
          p_club_id: string;
          p_players: Json;
        };
        Returns: Database['public']['Tables']['players']['Row'][];
      };
      import_roster: {
        Args: {
          p_club_id: string;
          p_players: Json;
          p_trials: Json;
        };
        Returns: Json;
      };
      include_roster_aid_in_call_up: {
        Args: {
          p_call_up_id: string;
          p_guest_id: string;
        };
        Returns: undefined;
      };
      include_roster_trial_in_call_up: {
        Args: {
          p_call_up_id: string;
          p_trial_id: string;
        };
        Returns: undefined;
      };
      is_ea_id_available: {
        Args: {
          p_ea_id: string;
        };
        Returns: boolean;
      };
      leave_club: {
        Args: {
          p_club_id: string;
        };
        Returns: undefined;
      };
      lineup_position_experience: {
        Args: {
          p_call_id: string;
        };
        Returns: { player_id: string; category: string; appearances: number }[];
      };
      link_club_ea: {
        Args: {
          p_club_id: string;
          p_ea_club_id: string;
          p_ea_name: string;
          p_platform: string;
          p_expected_ea_id?: string;
        };
        Returns: Json;
      };
      link_player_account: {
        Args: {
          p_player_id: string;
          p_user_id: string;
        };
        Returns: Database['public']['Tables']['players']['Row'][];
      };
      list_analyst_reviewed_video: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      list_call_up_history: {
        Args: {
          p_club_id: string;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      list_call_up_history_ratings: {
        Args: {
          p_club_id: string;
        };
        Returns: { call_up_id: string; average_score: number }[];
      };
      list_inactive_club_members: {
        Args: {
          p_club_id: string;
        };
        Returns: { user_id: string; username: string; role: Database['public']['Enums']['club_role']; last_active_at: string; has_player_card: boolean; sole_captain: boolean }[];
      };
      list_lineup_drafts: {
        Args: {
          p_call_id: string;
        };
        Returns: Json;
      };
      list_lineup_guests: {
        Args: {
          p_call_id: string;
        };
        Returns: { id: string; name: string; kind: string; retained: boolean; trial_id: string; aid_id: string; source_trial_id: string }[];
      };
      list_player_incidents: {
        Args: {
          p_club_id: string;
          p_active_only?: boolean;
          p_call_up_id?: string;
          p_offset?: number;
        };
        Returns: Database['public']['Tables']['player_incidents']['Row'][];
      };
      list_player_link_requests: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      list_published_club_chronicles: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      list_rating_call_ups: {
        Args: {
          p_club_id: string;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      list_roster_helpers: {
        Args: {
          p_club_id: string;
        };
        Returns: { id: string; name: string }[];
      };
      list_roster_notification_status: {
        Args: {
          p_club_id: string;
        };
        Returns: { player_id: string; status: string; checked_at: string; vote_notifications: boolean }[];
      };
      list_unlinked_club_members: {
        Args: {
          p_club_id: string;
        };
        Returns: { user_id: string; username: string; role: Database['public']['Enums']['club_role']; joined_at: string }[];
      };
      pause_ea_history_sync: {
        Args: {
          p_seconds: number;
        };
        Returns: undefined;
      };
      prepare_call_up_push: {
        Args: {
          p_club_id: string;
          p_call_up_id: string;
          p_event_key: string;
          p_kind: string;
        };
        Returns: string;
      };
      prepare_due_call_up_reminders: {
        Args: {
          p_limit?: number;
        };
        Returns: string;
      };
      prepare_due_trial_reminders: {
        Args: {
          p_limit?: number;
        };
        Returns: string;
      };
      prepare_player_onboarding: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      promote_trial: {
        Args: {
          p_trial_id: string;
          p_category: Database['public']['Enums']['roster_category'];
          p_existing_player_id?: string;
        };
        Returns: Database['public']['Tables']['players']['Row'][];
      };
      publish_club_chronicle: {
        Args: {
          p_club_id: string;
          p_call_id: string;
          p_evidence_key: string;
        };
        Returns: string;
      };
      publish_lineup_draft: {
        Args: {
          p_draft_id: string;
          p_acknowledged_incidents?: string[];
        };
        Returns: undefined;
      };
      publish_lineup_workspace: {
        Args: {
          p_call_id: string;
          p_draft_id: string;
          p_token: string;
          p_revision: number;
          p_publication_revision: number;
          p_acknowledged_incidents?: string[];
        };
        Returns: Json;
      };
      read_analyst_scoped_archive: {
        Args: {
          p_club_id: string;
          p_match_ids: string[];
        };
        Returns: Json;
      };
      read_call_up_ea_review: {
        Args: {
          p_club_id: string;
          p_call_up_id: string;
        };
        Returns: Json;
      };
      read_call_up_rating_averages: {
        Args: {
          p_call_up_id: string;
        };
        Returns: { call_up_player_id: string; average_score: number; rating_count: number }[];
      };
      read_chronicle_opponents: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      read_chronicle_reviewed_video: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      read_chronicle_team_progress: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      read_club_activation: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      read_club_chronicle_preferences: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      read_club_dashboard_records: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      read_club_ea_link: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      read_club_premium: {
        Args: {
          p_club_id: string;
        };
        Returns: boolean;
      };
      read_club_relay_schedules: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      read_club_tournament_record: {
        Args: {
          p_club_id: string;
          p_ea_club_id?: string;
        };
        Returns: Json;
      };
      read_club_vpg_awards: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      read_ea_club_history: {
        Args: {
          p_club_id: string;
          p_ea_club_id?: string;
          p_match_type?: string;
          p_offset?: number;
        };
        Returns: Json;
      };
      read_historical_lineup: {
        Args: {
          p_call_id: string;
        };
        Returns: Json;
      };
      read_latest_club_chronicle: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      read_latest_published_club_chronicle: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      read_lineup: {
        Args: {
          p_call_id: string;
        };
        Returns: Json;
      };
      read_lineup_access: {
        Args: {
          p_call_id: string;
        };
        Returns: Json;
      };
      read_lineup_instructions: {
        Args: {
          p_call_id: string;
        };
        Returns: { id: string; player_id: string; player_name: string; body: string; captain_name: string; published_at: string; recipient_linked: boolean }[];
      };
      read_lineup_preference: {
        Args: {
          p_club_id: string;
        };
        Returns: Json;
      };
      read_lineup_workspace: {
        Args: {
          p_call_id: string;
        };
        Returns: Json;
      };
      read_my_player_ratings: {
        Args: {
          p_call_up_id: string;
        };
        Returns: Database['public']['Tables']['player_ratings']['Row'][];
      };
      read_player_linked_account: {
        Args: {
          p_club_id: string;
          p_player_id: string;
          p_expected_link_version: string;
        };
        Returns: string;
      };
      read_published_lineup: {
        Args: {
          p_call_id: string;
        };
        Returns: Json;
      };
      read_rating_lineup: {
        Args: {
          p_call_id: string;
        };
        Returns: Json;
      };
      read_reviewed_match_video_stats: {
        Args: {
          p_club_id: string;
          p_ea_match_id: string;
        };
        Returns: Json;
      };
      read_team_video_analytics: {
        Args: {
          p_club_id: string;
          p_stage: string;
          p_match_type: string;
          p_from: string;
          p_until: string;
          p_limit?: number;
        };
        Returns: Json;
      };
      read_trial_history: {
        Args: {
          p_club_id: string;
          p_offset?: number;
        };
        Returns: Json;
      };
      read_twitch_identity_links: {
        Args: {
          p_club: string;
          p_user: string;
        };
        Returns: Json;
      };
      record_account_activity: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      record_ea_history_sync: {
        Args: {
          p_period_id: string;
          p_lease_id: string;
          p_matches: Json;
          p_snapshots: Json;
          p_errors: Json;
          p_retry_seconds?: number;
        };
        Returns: number;
      };
      record_player_incident: {
        Args: {
          p_call_up_id: string;
          p_entry_id: string;
          p_kind: string;
          p_note?: string;
        };
        Returns: Json;
      };
      record_reviewed_team_video_evidence: {
        Args: {
          p_club_id: string;
          p_match_row_id: string;
          p_stage: string;
          p_source_id: string;
          p_club_side: string;
          p_metrics: Json;
        };
        Returns: boolean;
      };
      record_transferplay_relay_sync: {
        Args: {
          p_club_id: string;
          p_lease_id: string;
          p_events: Json;
          p_status?: string;
          p_checks?: Json;
          p_more?: boolean;
        };
        Returns: number;
      };
      redeem_club_invitation: {
        Args: {
          p_club_id: string;
          p_token: string;
        };
        Returns: Database['public']['Tables']['club_members']['Row'][];
      };
      refresh_call_up_roster: {
        Args: {
          p_call_up_id: string;
          p_reopen?: boolean;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      register_push_device: {
        Args: {
          p_device_id: string;
          p_expo_push_token: string;
          p_platform: string;
        };
        Returns: undefined;
      };
      release_lineup_workspace: {
        Args: {
          p_draft_id: string;
          p_token: string;
        };
        Returns: boolean;
      };
      remove_call_up_trial: {
        Args: {
          p_trial_id: string;
        };
        Returns: undefined;
      };
      remove_roster_helper: {
        Args: {
          p_guest_id: string;
        };
        Returns: undefined;
      };
      remove_unlinked_club_member: {
        Args: {
          p_club_id: string;
          p_user_id: string;
        };
        Returns: undefined;
      };
      reorder_aids: {
        Args: {
          p_call_up_id: string;
          p_ids: string[];
        };
        Returns: undefined;
      };
      reorder_players: {
        Args: {
          p_club_id: string;
          p_category: Database['public']['Enums']['roster_category'];
          p_ids: string[];
        };
        Returns: undefined;
      };
      reorder_trials: {
        Args: {
          p_club_id: string;
          p_ids: string[];
        };
        Returns: undefined;
      };
      report_push_device_status: {
        Args: {
          p_device_id: string;
          p_state: string;
        };
        Returns: undefined;
      };
      request_player_link: {
        Args: {
          p_club_id: string;
          p_player_id: string;
        };
        Returns: undefined;
      };
      request_to_join: {
        Args: {
          p_club_id: string;
        };
        Returns: Database['public']['Tables']['join_requests']['Row'][];
      };
      reserve_analyst_ai_request: {
        Args: {
          p_club_id: string;
          p_user_id: string;
        };
        Returns: string;
      };
      respond_from_notification: {
        Args: {
          p_club_id: string;
          p_call_up_id: string;
          p_availability: Database['public']['Enums']['availability_status'];
          p_action_id: string;
        };
        Returns: Database['public']['Tables']['call_up_players']['Row'][];
      };
      respond_to_call_up: {
        Args: {
          p_call_up_player_id: string;
          p_availability: Database['public']['Enums']['availability_status'];
        };
        Returns: Database['public']['Tables']['call_up_players']['Row'][];
      };
      restart_call_up: {
        Args: {
          p_call_up_id: string;
          p_expected_version: number;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      review_join_request: {
        Args: {
          p_request_id: string;
          p_approve: boolean;
          p_player_id?: string;
        };
        Returns: Database['public']['Tables']['join_requests']['Row'][];
      };
      review_player_link: {
        Args: {
          p_club_id: string;
          p_user_id: string;
          p_approve: boolean;
        };
        Returns: undefined;
      };
      revoke_club_invitation: {
        Args: {
          p_invitation_id: string;
        };
        Returns: undefined;
      };
      save_call_up_aid_with_contact: {
        Args: {
          p_call_up_id: string;
          p_body: string;
          p_phone?: string;
          p_aid_id?: string;
        };
        Returns: Database['public']['Tables']['call_up_aids']['Row'][];
      };
      save_call_up_contact: {
        Args: {
          p_call_up_id: string;
          p_kind: string;
          p_entry_id: string;
          p_phone?: string;
        };
        Returns: undefined;
      };
      save_call_up_ea_review: {
        Args: {
          p_club_id: string;
          p_call_up_id: string;
          p_match_ids: string[];
          p_expected_revision?: string;
        };
        Returns: Json;
      };
      save_club_chronicle_preferences: {
        Args: {
          p_club_id: string;
          p_publication: string;
          p_notes: string;
          p_version: number;
        };
        Returns: Json;
      };
      save_club_trial_with_contact: {
        Args: {
          p_club_id: string;
          p_name: string;
          p_notes?: string;
          p_phone?: string;
          p_trial_id?: string;
        };
        Returns: Database['public']['Tables']['club_trials']['Row'][];
      };
      save_lineup: {
        Args: {
          p_call_id: string;
          p_revision: number;
          p_document: Json;
          p_publish?: boolean;
        };
        Returns: number;
      };
      save_lineup_draft: {
        Args: {
          p_call_id: string;
          p_draft_id: string;
          p_revision: number;
          p_title: string;
          p_document: Json;
          p_submit?: boolean;
          p_suggested_changes?: number;
        };
        Returns: Json;
      };
      save_lineup_draft_with_instructions: {
        Args: {
          p_call_id: string;
          p_draft_id: string;
          p_revision: number;
          p_title: string;
          p_document: Json;
          p_submit?: boolean;
          p_suggested_changes?: number;
          p_instructions?: Json;
        };
        Returns: Json;
      };
      save_lineup_preference: {
        Args: {
          p_club_id: string;
          p_formation: string;
          p_slots: Json;
        };
        Returns: Json;
      };
      save_my_player_ratings: {
        Args: {
          p_call_up_id: string;
          p_ratings: Json;
        };
        Returns: number;
      };
      save_player_ratings: {
        Args: {
          p_call_up_id: string;
          p_ratings: Json;
        };
        Returns: number;
      };
      save_scheduled_club_trial: {
        Args: {
          p_club_id: string;
          p_name: string;
          p_notes?: string;
          p_phone?: string;
          p_trial_id?: string;
          p_scheduled_on?: string;
        };
        Returns: Database['public']['Tables']['club_trials']['Row'][];
      };
      search_clubs: {
        Args: {
          p_query: string;
        };
        Returns: { club_id: string; name: string; description: string; crest_path: string; is_premium: boolean }[];
      };
      set_call_up_guest_availability: {
        Args: {
          p_call_up_id: string;
          p_kind: string;
          p_entry_id: string;
          p_available: boolean;
          p_local_date: string;
        };
        Returns: undefined;
      };
      set_club_crest: {
        Args: {
          p_club_id: string;
          p_has_crest: boolean;
        };
        Returns: Database['public']['Tables']['clubs']['Row'][];
      };
      set_club_decision_lock: {
        Args: {
          p_club_id: string;
          p_enabled: boolean;
          p_call_up_player_id?: string;
        };
        Returns: boolean;
      };
      set_club_member: {
        Args: {
          p_club_id: string;
          p_user_id: string;
          p_role: Database['public']['Enums']['club_role'];
          p_is_active: boolean;
        };
        Returns: Database['public']['Tables']['club_members']['Row'][];
      };
      set_lineup_kit_colors: {
        Args: {
          p_club_id: string;
          p_player_color: string;
          p_jersey_color: string;
          p_goalkeeper_color: string;
        };
        Returns: Json;
      };
      set_lineup_player_color: {
        Args: {
          p_club_id: string;
          p_color: string;
        };
        Returns: string;
      };
      set_lineup_player_colors: {
        Args: {
          p_club_id: string;
          p_player_color: string;
          p_jersey_color: string;
        };
        Returns: Json;
      };
      set_lineup_position_lock: {
        Args: {
          p_club_id: string;
          p_locked: boolean;
        };
        Returns: boolean;
      };
      set_notification_preferences: {
        Args: {
          p_vote_notifications: boolean;
        };
        Returns: Database['public']['Tables']['notification_preferences']['Row'][];
      };
      set_preferred_language: {
        Args: {
          p_language: string;
        };
        Returns: undefined;
      };
      set_rating_visibility: {
        Args: {
          p_club_id: string;
          p_visibility: string;
        };
        Returns: undefined;
      };
      stop_recurring_call_up: {
        Args: {
          p_club_id: string;
        };
        Returns: undefined;
      };
      sync_call_up_trial_from_roster: {
        Args: {
          p_call_up_id: string;
          p_trial_id: string;
        };
        Returns: Database['public']['Tables']['call_up_trials']['Row'][];
      };
      unlink_club_ea: {
        Args: {
          p_club_id: string;
          p_expected_ea_id: string;
        };
        Returns: boolean;
      };
      unlink_player_account: {
        Args: {
          p_club_id: string;
          p_player_id: string;
          p_expected_user_id: string;
          p_expected_link_version: string;
        };
        Returns: Database['public']['Tables']['players']['Row'][];
      };
      unlink_twitch_identity: {
        Args: {
          p_club: string;
          p_user: string;
        };
        Returns: boolean;
      };
      update_call_up: {
        Args: {
          p_call_up_id: string;
          p_starts_at: string;
          p_status: Database['public']['Enums']['call_up_status'];
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      update_call_up_with_end: {
        Args: {
          p_call_up_id: string;
          p_starts_at: string;
          p_status: Database['public']['Enums']['call_up_status'];
          p_ends_at: string;
          p_last_notice_at?: string;
          p_closes_at?: string;
          p_ratings_enabled?: boolean;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      update_call_up_with_evaluation: {
        Args: {
          p_call_up_id: string;
          p_starts_at: string;
          p_status: Database['public']['Enums']['call_up_status'];
          p_last_notice_at?: string;
          p_closes_at?: string;
          p_evaluation_at?: string;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      update_call_up_with_notice: {
        Args: {
          p_call_up_id: string;
          p_starts_at: string;
          p_status: Database['public']['Enums']['call_up_status'];
          p_last_notice_at?: string;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      update_call_up_with_schedule: {
        Args: {
          p_call_up_id: string;
          p_starts_at: string;
          p_status: Database['public']['Enums']['call_up_status'];
          p_last_notice_at?: string;
          p_closes_at?: string;
        };
        Returns: Database['public']['Tables']['call_ups']['Row'][];
      };
      vote_lineup_draft: {
        Args: {
          p_draft_id: string;
          p_approved: boolean;
        };
        Returns: undefined;
      };
      vote_lineup_workspace: {
        Args: {
          p_call_id: string;
          p_draft_id: string;
          p_approved: boolean;
        };
        Returns: Json;
      };
      withdraw_trial: {
        Args: {
          p_trial_id: string;
        };
        Returns: Database['public']['Tables']['club_trials']['Row'][];
      };
    };
    Enums: {
      availability_status: 'unanswered' | 'available' | 'unavailable' | 'backup';
      call_up_status: 'draft' | 'open' | 'closed' | 'cancelled';
      club_billing_kind: 'premium' | 'activation';
      club_role: 'admin' | 'player';
      join_request_status: 'pending' | 'approved' | 'rejected';
      player_position: 'POR' | 'DFC' | 'LI' | 'LD' | 'MCD' | 'MC' | 'MCO' | 'MI' | 'MD' | 'EI' | 'ED' | 'DC';
      roster_category: 'goalkeepers' | 'centre_backs' | 'wide_backs' | 'midfielders' | 'attackers' | 'backups';
      trial_status: 'active' | 'withdrawn' | 'incorporated';
    };
    CompositeTypes: { [_ in never]: never };
  };
};

export type Tables<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row'];
export type Enums<T extends keyof Database['public']['Enums']> = Database['public']['Enums'][T];
