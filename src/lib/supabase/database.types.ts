export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      api_usage: {
        Row: {
          cost_aud: number | null
          cost_usd: number | null
          created_at: string
          created_by: string | null
          id: string
          kind: string
          model: string | null
          org_id: string
          reserved_aud: number
          run_id: string | null
          settled_at: string | null
          site_id: string | null
          site_name: string | null
          status: string
          updated_at: string
          usage: NonNullable<Json>
          usd_aud_rate: number | null
        }
        ComputedFields: never
        Insert: {
          cost_aud?: number | null
          cost_usd?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          model?: string | null
          org_id: string
          reserved_aud: number
          run_id?: string | null
          settled_at?: string | null
          site_id?: string | null
          site_name?: string | null
          status?: string
          updated_at?: string
          usage?: NonNullable<Json>
          usd_aud_rate?: number | null
        }
        Update: {
          cost_aud?: number | null
          cost_usd?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          model?: string | null
          org_id?: string
          reserved_aud?: number
          run_id?: string | null
          settled_at?: string | null
          site_id?: string | null
          site_name?: string | null
          status?: string
          updated_at?: string
          usage?: NonNullable<Json>
          usd_aud_rate?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "api_usage_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "api_usage_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "research_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "api_usage_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          created_at: string
          detail: NonNullable<Json>
          entity: string
          entity_id: string | null
          id: string
          org_id: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          detail?: NonNullable<Json>
          entity: string
          entity_id?: string | null
          id?: string
          org_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          detail?: NonNullable<Json>
          entity?: string
          entity_id?: string | null
          id?: string
          org_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      council_documents: {
        Row: {
          created_at: string
          draft_id: string
          file_deleted_at: string | null
          found: NonNullable<Json>
          id: string
          org_id: string
          page_count: number | null
          parts: NonNullable<Json>
          scanned_pages: number[]
          sha256: string | null
          size_bytes: number
          status: string
          storage_path: string
          title: string
          type: string
          updated_at: string
          uploaded_by: string | null
          url: string | null
          version_label: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          draft_id: string
          file_deleted_at?: string | null
          found?: NonNullable<Json>
          id?: string
          org_id: string
          page_count?: number | null
          parts?: NonNullable<Json>
          scanned_pages?: number[]
          sha256?: string | null
          size_bytes: number
          status?: string
          storage_path: string
          title: string
          type: string
          updated_at?: string
          uploaded_by?: string | null
          url?: string | null
          version_label?: string | null
        }
        Update: {
          created_at?: string
          draft_id?: string
          file_deleted_at?: string | null
          found?: NonNullable<Json>
          id?: string
          org_id?: string
          page_count?: number | null
          parts?: NonNullable<Json>
          scanned_pages?: number[]
          sha256?: string | null
          size_bytes?: number
          status?: string
          storage_path?: string
          title?: string
          type?: string
          updated_at?: string
          uploaded_by?: string | null
          url?: string | null
          version_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "council_documents_draft_id_org_id_fkey"
            columns: ["draft_id", "org_id"]
            isOneToOne: false
            referencedRelation: "council_drafts"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      council_drafts: {
        Row: {
          area_method: string
          areas: NonNullable<Json>
          base_pack_id: string | null
          base_version: number | null
          council: string
          created_at: string
          created_by: string | null
          decided: NonNullable<Json>
          decisions: NonNullable<Json>
          id: string
          lep: string | null
          org_id: string
          published_version: number | null
          read_plan: Json | null
          status: string
          test_addresses: NonNullable<Json>
          updated_at: string
          zone: string
        }
        ComputedFields: never
        Insert: {
          area_method?: string
          areas?: NonNullable<Json>
          base_pack_id?: string | null
          base_version?: number | null
          council: string
          created_at?: string
          created_by?: string | null
          decided?: NonNullable<Json>
          decisions?: NonNullable<Json>
          id?: string
          lep?: string | null
          org_id: string
          published_version?: number | null
          read_plan?: Json | null
          status?: string
          test_addresses?: NonNullable<Json>
          updated_at?: string
          zone?: string
        }
        Update: {
          area_method?: string
          areas?: NonNullable<Json>
          base_pack_id?: string | null
          base_version?: number | null
          council?: string
          created_at?: string
          created_by?: string | null
          decided?: NonNullable<Json>
          decisions?: NonNullable<Json>
          id?: string
          lep?: string | null
          org_id?: string
          published_version?: number | null
          read_plan?: Json | null
          status?: string
          test_addresses?: NonNullable<Json>
          updated_at?: string
          zone?: string
        }
        Relationships: [
          {
            foreignKeyName: "council_drafts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      council_reads: {
        Row: {
          created_at: string
          created_by: string | null
          document_id: string
          draft_id: string
          error: string | null
          finished_at: string | null
          id: string
          issues: NonNullable<Json>
          lane: number
          model: string | null
          org_id: string
          output: Json | null
          pages: number[]
          prompt_version: string
          status: string
          updated_at: string
          usage_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          document_id: string
          draft_id: string
          error?: string | null
          finished_at?: string | null
          id?: string
          issues?: NonNullable<Json>
          lane?: number
          model?: string | null
          org_id: string
          output?: Json | null
          pages: number[]
          prompt_version: string
          status?: string
          updated_at?: string
          usage_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          document_id?: string
          draft_id?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          issues?: NonNullable<Json>
          lane?: number
          model?: string | null
          org_id?: string
          output?: Json | null
          pages?: number[]
          prompt_version?: string
          status?: string
          updated_at?: string
          usage_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "council_reads_document_id_draft_id_fkey"
            columns: ["document_id", "draft_id"]
            isOneToOne: false
            referencedRelation: "council_documents"
            referencedColumns: ["id", "draft_id"]
          },
          {
            foreignKeyName: "council_reads_draft_id_org_id_fkey"
            columns: ["draft_id", "org_id"]
            isOneToOne: false
            referencedRelation: "council_drafts"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "council_reads_usage_id_fkey"
            columns: ["usage_id"]
            isOneToOne: false
            referencedRelation: "api_usage"
            referencedColumns: ["id"]
          },
        ]
      }
      council_searches: {
        Row: {
          created_at: string
          created_by: string | null
          draft_id: string
          error: string | null
          finished_at: string | null
          id: string
          issues: NonNullable<Json>
          model: string | null
          org_id: string
          prompt_version: string
          result: Json | null
          status: string
          updated_at: string
          usage_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          draft_id: string
          error?: string | null
          finished_at?: string | null
          id?: string
          issues?: NonNullable<Json>
          model?: string | null
          org_id: string
          prompt_version: string
          result?: Json | null
          status?: string
          updated_at?: string
          usage_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          draft_id?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          issues?: NonNullable<Json>
          model?: string | null
          org_id?: string
          prompt_version?: string
          result?: Json | null
          status?: string
          updated_at?: string
          usage_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "council_searches_draft_id_org_id_fkey"
            columns: ["draft_id", "org_id"]
            isOneToOne: false
            referencedRelation: "council_drafts"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "council_searches_usage_id_fkey"
            columns: ["usage_id"]
            isOneToOne: false
            referencedRelation: "api_usage"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          app_version: string | null
          browser: string | null
          created_at: string
          created_by: string | null
          description: string
          id: string
          importance: string
          org_id: string
          page: string
          reply: string | null
          reply_at: string | null
          reply_by: string | null
          reply_seen_at: string | null
          screen: string | null
          screenshot_mime: string | null
          screenshot_path: string | null
          screenshot_size: number | null
          screenshot_state: string | null
          site_id: string | null
          site_name: string | null
          stage: string | null
          status: string
          status_at: string | null
          status_by: string | null
          step: string | null
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          app_version?: string | null
          browser?: string | null
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          importance: string
          org_id: string
          page: string
          reply?: string | null
          reply_at?: string | null
          reply_by?: string | null
          reply_seen_at?: string | null
          screen?: string | null
          screenshot_mime?: string | null
          screenshot_path?: string | null
          screenshot_size?: number | null
          screenshot_state?: string | null
          site_id?: string | null
          site_name?: string | null
          stage?: string | null
          status?: string
          status_at?: string | null
          status_by?: string | null
          step?: string | null
          type: string
          updated_at?: string
        }
        Update: {
          app_version?: string | null
          browser?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          importance?: string
          org_id?: string
          page?: string
          reply?: string | null
          reply_at?: string | null
          reply_by?: string | null
          reply_seen_at?: string | null
          screen?: string | null
          screenshot_mime?: string | null
          screenshot_path?: string | null
          screenshot_size?: number | null
          screenshot_state?: string | null
          site_id?: string | null
          site_name?: string | null
          stage?: string | null
          status?: string
          status_at?: string | null
          status_by?: string | null
          step?: string | null
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_site_id_org_id_fkey"
            columns: ["site_id", "org_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      lender_terms: {
        Row: {
          applied: Json | null
          conditions: NonNullable<Json>
          created_at: string
          document_id: string | null
          equity_required: string | null
          establishment_fee_pct: number | null
          expires_on: string | null
          facility_limit: number | null
          fees: NonNullable<Json>
          file_path: string | null
          id: string
          interest_rate_pct: number | null
          issued_on: string | null
          lcr_basis: string | null
          lcr_pct: number | null
          lender: string | null
          line_fee_pct: number | null
          lvr_basis: string | null
          lvr_pct: number | null
          org_id: string
          presales_required: string | null
          run_id: string | null
          site_id: string | null
          term_months: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          applied?: Json | null
          conditions?: NonNullable<Json>
          created_at?: string
          document_id?: string | null
          equity_required?: string | null
          establishment_fee_pct?: number | null
          expires_on?: string | null
          facility_limit?: number | null
          fees?: NonNullable<Json>
          file_path?: string | null
          id?: string
          interest_rate_pct?: number | null
          issued_on?: string | null
          lcr_basis?: string | null
          lcr_pct?: number | null
          lender?: string | null
          line_fee_pct?: number | null
          lvr_basis?: string | null
          lvr_pct?: number | null
          org_id: string
          presales_required?: string | null
          run_id?: string | null
          site_id?: string | null
          term_months?: number | null
          updated_at?: string
        }
        Update: {
          applied?: Json | null
          conditions?: NonNullable<Json>
          created_at?: string
          document_id?: string | null
          equity_required?: string | null
          establishment_fee_pct?: number | null
          expires_on?: string | null
          facility_limit?: number | null
          fees?: NonNullable<Json>
          file_path?: string | null
          id?: string
          interest_rate_pct?: number | null
          issued_on?: string | null
          lcr_basis?: string | null
          lcr_pct?: number | null
          lender?: string | null
          line_fee_pct?: number | null
          lvr_basis?: string | null
          lvr_pct?: number | null
          org_id?: string
          presales_required?: string | null
          run_id?: string | null
          site_id?: string | null
          term_months?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lender_terms_document_fk"
            columns: ["document_id", "site_id"]
            isOneToOne: false
            referencedRelation: "site_documents"
            referencedColumns: ["id", "site_id"]
          },
          {
            foreignKeyName: "lender_terms_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lender_terms_run_fk"
            columns: ["run_id", "site_id"]
            isOneToOne: false
            referencedRelation: "research_runs"
            referencedColumns: ["id", "site_id"]
          },
          {
            foreignKeyName: "lender_terms_site_id_org_id_fkey"
            columns: ["site_id", "org_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      memberships: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          org_id: string
          role: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          id?: string
          org_id: string
          role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          org_id?: string
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      organisations: {
        Row: {
          analyst_monthly_limit_aud: number
          created_at: string
          defaults: NonNullable<Json>
          id: string
          logo_path: string | null
          monthly_spend_cap_aud: number
          name: string
          support_email: string | null
          updated_at: string
          usd_aud_rate: number
        }
        ComputedFields: never
        Insert: {
          analyst_monthly_limit_aud?: number
          created_at?: string
          defaults?: NonNullable<Json>
          id?: string
          logo_path?: string | null
          monthly_spend_cap_aud?: number
          name: string
          support_email?: string | null
          updated_at?: string
          usd_aud_rate?: number
        }
        Update: {
          analyst_monthly_limit_aud?: number
          created_at?: string
          defaults?: NonNullable<Json>
          id?: string
          logo_path?: string | null
          monthly_spend_cap_aud?: number
          name?: string
          support_email?: string | null
          updated_at?: string
          usd_aud_rate?: number
        }
        Relationships: []
      }
      pathway_history: {
        Row: {
          basis: NonNullable<Json>
          created_at: string
          created_by: string | null
          detail: NonNullable<Json>
          id: string
          org_id: string
          previous: string | null
          recommended: string
          seq: number
          site_id: string
        }
        ComputedFields: never
        Insert: {
          basis: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          detail?: NonNullable<Json>
          id?: string
          org_id: string
          previous?: string | null
          recommended: string
          seq: number
          site_id: string
        }
        Update: {
          basis?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          detail?: NonNullable<Json>
          id?: string
          org_id?: string
          previous?: string | null
          recommended?: string
          seq?: number
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pathway_history_site_id_org_id_fkey"
            columns: ["site_id", "org_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      precedents: {
        Row: {
          address: string
          approx: boolean
          council: string | null
          created_at: string
          created_by: string | null
          da_number: string | null
          decided: string | null
          frontage_m: number | null
          fsr: number | null
          id: string
          lodged: string | null
          lot_dp: string | null
          lots: NonNullable<Json>
          months_to_decide: number | null
          notes: string | null
          org_id: string
          outcome: string
          pathway: string | null
          route: string
          site_area_m2: number | null
          source: string | null
          source_url: string | null
          street_key: string
          suburb: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address: string
          approx?: boolean
          council?: string | null
          created_at?: string
          created_by?: string | null
          da_number?: string | null
          decided?: string | null
          frontage_m?: number | null
          fsr?: number | null
          id?: string
          lodged?: string | null
          lot_dp?: string | null
          lots?: NonNullable<Json>
          months_to_decide?: number | null
          notes?: string | null
          org_id: string
          outcome?: string
          pathway?: string | null
          route: string
          site_area_m2?: number | null
          source?: string | null
          source_url?: string | null
          street_key: string
          suburb?: string | null
          updated_at?: string
        }
        Update: {
          address?: string
          approx?: boolean
          council?: string | null
          created_at?: string
          created_by?: string | null
          da_number?: string | null
          decided?: string | null
          frontage_m?: number | null
          fsr?: number | null
          id?: string
          lodged?: string | null
          lot_dp?: string | null
          lots?: NonNullable<Json>
          months_to_decide?: number | null
          notes?: string | null
          org_id?: string
          outcome?: string
          pathway?: string | null
          route?: string
          site_area_m2?: number | null
          source?: string | null
          source_url?: string | null
          street_key?: string
          suburb?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "precedents_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      quotes: {
        Row: {
          allowance_item: string | null
          amount_ex_gst: number | null
          amount_stated: number | null
          applied: Json | null
          created_at: string
          created_by: string | null
          document_id: string | null
          exclusions: NonNullable<Json>
          expires_on: string | null
          floor_area_m2: number | null
          gst_basis: string | null
          id: string
          inclusions: NonNullable<Json>
          issued_on: string | null
          lines: NonNullable<Json>
          org_id: string
          run_id: string | null
          scope: string
          site_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowance_item?: string | null
          amount_ex_gst?: number | null
          amount_stated?: number | null
          applied?: Json | null
          created_at?: string
          created_by?: string | null
          document_id?: string | null
          exclusions?: NonNullable<Json>
          expires_on?: string | null
          floor_area_m2?: number | null
          gst_basis?: string | null
          id?: string
          inclusions?: NonNullable<Json>
          issued_on?: string | null
          lines?: NonNullable<Json>
          org_id: string
          run_id?: string | null
          scope: string
          site_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          allowance_item?: string | null
          amount_ex_gst?: number | null
          amount_stated?: number | null
          applied?: Json | null
          created_at?: string
          created_by?: string | null
          document_id?: string | null
          exclusions?: NonNullable<Json>
          expires_on?: string | null
          floor_area_m2?: number | null
          gst_basis?: string | null
          id?: string
          inclusions?: NonNullable<Json>
          issued_on?: string | null
          lines?: NonNullable<Json>
          org_id?: string
          run_id?: string | null
          scope?: string
          site_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quotes_document_fk"
            columns: ["document_id", "site_id"]
            isOneToOne: false
            referencedRelation: "site_documents"
            referencedColumns: ["id", "site_id"]
          },
          {
            foreignKeyName: "quotes_run_fk"
            columns: ["run_id", "site_id"]
            isOneToOne: false
            referencedRelation: "research_runs"
            referencedColumns: ["id", "site_id"]
          },
          {
            foreignKeyName: "quotes_site_id_org_id_fkey"
            columns: ["site_id", "org_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      reports: {
        Row: {
          created_at: string
          created_by: string | null
          docx_path: string | null
          id: string
          kind: string
          org_id: string
          pdf_path: string | null
          public_expires_at: string | null
          public_token: string | null
          published: boolean
          scenario_id: string | null
          site_id: string
          snapshot: NonNullable<Json>
          updated_at: string
          version: number
          xlsx_path: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          docx_path?: string | null
          id?: string
          kind?: string
          org_id: string
          pdf_path?: string | null
          public_expires_at?: string | null
          public_token?: string | null
          published?: boolean
          scenario_id?: string | null
          site_id: string
          snapshot?: NonNullable<Json>
          updated_at?: string
          version: number
          xlsx_path?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          docx_path?: string | null
          id?: string
          kind?: string
          org_id?: string
          pdf_path?: string | null
          public_expires_at?: string | null
          public_token?: string | null
          published?: boolean
          scenario_id?: string | null
          site_id?: string
          snapshot?: NonNullable<Json>
          updated_at?: string
          version?: number
          xlsx_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reports_scenario_id_site_id_fkey"
            columns: ["scenario_id", "site_id"]
            isOneToOne: false
            referencedRelation: "scenarios"
            referencedColumns: ["id", "site_id"]
          },
          {
            foreignKeyName: "reports_site_id_org_id_fkey"
            columns: ["site_id", "org_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      research_runs: {
        Row: {
          cost_aud: number
          created_at: string
          document_id: string | null
          error: string | null
          finished_at: string | null
          id: string
          inputs: Json | null
          kind: string
          model: string | null
          org_id: string
          proposals: NonNullable<Json>
          run_by: string | null
          searches: number
          site_id: string
          started_at: string
          status: string
          step_claude: Json | null
          step_document: Json | null
          step_planning: Json | null
          step_sales: Json | null
          steps: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cost_aud?: number
          created_at?: string
          document_id?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          inputs?: Json | null
          kind?: string
          model?: string | null
          org_id: string
          proposals?: NonNullable<Json>
          run_by?: string | null
          searches?: number
          site_id: string
          started_at?: string
          status?: string
          step_claude?: Json | null
          step_document?: Json | null
          step_planning?: Json | null
          step_sales?: Json | null
          steps?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          cost_aud?: number
          created_at?: string
          document_id?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          inputs?: Json | null
          kind?: string
          model?: string | null
          org_id?: string
          proposals?: NonNullable<Json>
          run_by?: string | null
          searches?: number
          site_id?: string
          started_at?: string
          status?: string
          step_claude?: Json | null
          step_document?: Json | null
          step_planning?: Json | null
          step_sales?: Json | null
          steps?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "research_runs_document_fk"
            columns: ["document_id", "site_id"]
            isOneToOne: false
            referencedRelation: "site_documents"
            referencedColumns: ["id", "site_id"]
          },
          {
            foreignKeyName: "research_runs_site_id_org_id_fkey"
            columns: ["site_id", "org_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      rule_pack_versions: {
        Row: {
          created_at: string
          evidence: NonNullable<Json>
          id: string
          note: string | null
          org_id: string
          pack: Json | null
          pack_id: string
          published_by: string | null
          restored_from: number | null
          starts_on: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          evidence?: NonNullable<Json>
          id?: string
          note?: string | null
          org_id: string
          pack?: Json | null
          pack_id: string
          published_by?: string | null
          restored_from?: number | null
          starts_on: string
          version: number
        }
        Update: {
          created_at?: string
          evidence?: NonNullable<Json>
          id?: string
          note?: string | null
          org_id?: string
          pack?: Json | null
          pack_id?: string
          published_by?: string | null
          restored_from?: number | null
          starts_on?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "rule_pack_versions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_evidence: {
        Row: {
          accepted: boolean
          address: string
          address_key: string | null
          adj_reason: string | null
          adjustment_pct: number
          baths: number | null
          beds: number | null
          cars: number | null
          created_at: string
          description: string | null
          distance_basis: string | null
          distance_m: number | null
          distinct_from: string[]
          field_sources: NonNullable<Json>
          gfa_m2: number | null
          id: string
          included: boolean
          land_m2: number | null
          licensed: boolean
          new_build: boolean | null
          org_id: string
          price: number | null
          run_id: string | null
          seen_in: string | null
          site_id: string
          sold_date: string | null
          sold_date_precision: string
          source: string
          source_url: string | null
          source_urls: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted?: boolean
          address: string
          address_key?: string | null
          adj_reason?: string | null
          adjustment_pct?: number
          baths?: number | null
          beds?: number | null
          cars?: number | null
          created_at?: string
          description?: string | null
          distance_basis?: string | null
          distance_m?: number | null
          distinct_from?: string[]
          field_sources?: NonNullable<Json>
          gfa_m2?: number | null
          id?: string
          included?: boolean
          land_m2?: number | null
          licensed?: boolean
          new_build?: boolean | null
          org_id: string
          price?: number | null
          run_id?: string | null
          seen_in?: string | null
          site_id: string
          sold_date?: string | null
          sold_date_precision?: string
          source?: string
          source_url?: string | null
          source_urls?: string[]
          updated_at?: string
        }
        Update: {
          accepted?: boolean
          address?: string
          address_key?: string | null
          adj_reason?: string | null
          adjustment_pct?: number
          baths?: number | null
          beds?: number | null
          cars?: number | null
          created_at?: string
          description?: string | null
          distance_basis?: string | null
          distance_m?: number | null
          distinct_from?: string[]
          field_sources?: NonNullable<Json>
          gfa_m2?: number | null
          id?: string
          included?: boolean
          land_m2?: number | null
          licensed?: boolean
          new_build?: boolean | null
          org_id?: string
          price?: number | null
          run_id?: string | null
          seen_in?: string | null
          site_id?: string
          sold_date?: string | null
          sold_date_precision?: string
          source?: string
          source_url?: string | null
          source_urls?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_evidence_run_fk"
            columns: ["run_id", "site_id"]
            isOneToOne: false
            referencedRelation: "research_runs"
            referencedColumns: ["id", "site_id"]
          },
          {
            foreignKeyName: "sales_evidence_site_id_org_id_fkey"
            columns: ["site_id", "org_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      scenarios: {
        Row: {
          appraisal: Json | null
          contributions: Json | null
          created_at: string
          dev_pathway: string | null
          dev_type: string
          id: string
          inputs: NonNullable<Json>
          lender_terms_id: string | null
          mode: string
          name: string
          org_id: string
          pathway_eval: Json | null
          product: NonNullable<Json>
          results: Json | null
          sale_price: Json | null
          site_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          appraisal?: Json | null
          contributions?: Json | null
          created_at?: string
          dev_pathway?: string | null
          dev_type: string
          id?: string
          inputs?: NonNullable<Json>
          lender_terms_id?: string | null
          mode?: string
          name: string
          org_id: string
          pathway_eval?: Json | null
          product?: NonNullable<Json>
          results?: Json | null
          sale_price?: Json | null
          site_id: string
          updated_at?: string
        }
        Update: {
          appraisal?: Json | null
          contributions?: Json | null
          created_at?: string
          dev_pathway?: string | null
          dev_type?: string
          id?: string
          inputs?: NonNullable<Json>
          lender_terms_id?: string | null
          mode?: string
          name?: string
          org_id?: string
          pathway_eval?: Json | null
          product?: NonNullable<Json>
          results?: Json | null
          sale_price?: Json | null
          site_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scenarios_lender_terms_id_org_id_fkey"
            columns: ["lender_terms_id", "org_id"]
            isOneToOne: false
            referencedRelation: "lender_terms"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "scenarios_site_id_org_id_fkey"
            columns: ["site_id", "org_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      site_documents: {
        Row: {
          created_at: string
          file_deleted_at: string | null
          file_deleted_by: string | null
          id: string
          kind: string
          mime_type: string
          org_id: string
          page_count: number | null
          sha256: string | null
          site_id: string
          size_bytes: number
          status: string
          storage_path: string
          updated_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          file_deleted_at?: string | null
          file_deleted_by?: string | null
          id?: string
          kind: string
          mime_type: string
          org_id: string
          page_count?: number | null
          sha256?: string | null
          site_id: string
          size_bytes: number
          status?: string
          storage_path: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          file_deleted_at?: string | null
          file_deleted_by?: string | null
          id?: string
          kind?: string
          mime_type?: string
          org_id?: string
          page_count?: number | null
          sha256?: string | null
          site_id?: string
          size_bytes?: number
          status?: string
          storage_path?: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "site_documents_site_id_org_id_fkey"
            columns: ["site_id", "org_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      site_offers: {
        Row: {
          conditions: NonNullable<Json>
          created_at: string
          id: string
          min_margin_pct: number | null
          org_id: string
          risks: NonNullable<Json>
          site_id: string
          target_margin_pct: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          conditions?: NonNullable<Json>
          created_at?: string
          id?: string
          min_margin_pct?: number | null
          org_id: string
          risks?: NonNullable<Json>
          site_id: string
          target_margin_pct?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          conditions?: NonNullable<Json>
          created_at?: string
          id?: string
          min_margin_pct?: number | null
          org_id?: string
          risks?: NonNullable<Json>
          site_id?: string
          target_margin_pct?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "site_offers_site_id_org_id_fkey"
            columns: ["site_id", "org_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      site_shares: {
        Row: {
          access: string
          created_at: string
          id: string
          org_id: string
          shared_by: string | null
          site_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access: string
          created_at?: string
          id?: string
          org_id: string
          shared_by?: string | null
          site_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          access?: string
          created_at?: string
          id?: string
          org_id?: string
          shared_by?: string | null
          site_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "site_shares_org_id_user_id_fkey"
            columns: ["org_id", "user_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["org_id", "user_id"]
          },
          {
            foreignKeyName: "site_shares_site_id_org_id_fkey"
            columns: ["site_id", "org_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      sites: {
        Row: {
          active_scenario_id: string | null
          address: string | null
          check_later: NonNullable<Json>
          checks: NonNullable<Json>
          controls: NonNullable<Json>
          council: string | null
          created_at: string
          created_by: string | null
          facts: NonNullable<Json>
          field_meta: NonNullable<Json>
          frontage_accepted: boolean
          frontage_m: number | null
          frontage_source: string | null
          gate_waivers: NonNullable<Json>
          id: string
          ignored_near_misses: string[]
          lat: number | null
          lng: number | null
          lot_dp: string | null
          name: string
          not_proceeding: Json | null
          org_id: string
          pathway: string | null
          pathway_decision: Json | null
          permissibility: string | null
          research_status: string
          site_area_accepted: boolean
          site_area_m2: number | null
          site_area_source: string | null
          status: string
          updated_at: string
          variations: NonNullable<Json>
          visibility: string
          zone: string | null
        }
        ComputedFields: never
        Insert: {
          active_scenario_id?: string | null
          address?: string | null
          check_later?: NonNullable<Json>
          checks?: NonNullable<Json>
          controls?: NonNullable<Json>
          council?: string | null
          created_at?: string
          created_by?: string | null
          facts?: NonNullable<Json>
          field_meta?: NonNullable<Json>
          frontage_accepted?: boolean
          frontage_m?: number | null
          frontage_source?: string | null
          gate_waivers?: NonNullable<Json>
          id?: string
          ignored_near_misses?: string[]
          lat?: number | null
          lng?: number | null
          lot_dp?: string | null
          name: string
          not_proceeding?: Json | null
          org_id: string
          pathway?: string | null
          pathway_decision?: Json | null
          permissibility?: string | null
          research_status?: string
          site_area_accepted?: boolean
          site_area_m2?: number | null
          site_area_source?: string | null
          status?: string
          updated_at?: string
          variations?: NonNullable<Json>
          visibility?: string
          zone?: string | null
        }
        Update: {
          active_scenario_id?: string | null
          address?: string | null
          check_later?: NonNullable<Json>
          checks?: NonNullable<Json>
          controls?: NonNullable<Json>
          council?: string | null
          created_at?: string
          created_by?: string | null
          facts?: NonNullable<Json>
          field_meta?: NonNullable<Json>
          frontage_accepted?: boolean
          frontage_m?: number | null
          frontage_source?: string | null
          gate_waivers?: NonNullable<Json>
          id?: string
          ignored_near_misses?: string[]
          lat?: number | null
          lng?: number | null
          lot_dp?: string | null
          name?: string
          not_proceeding?: Json | null
          org_id?: string
          pathway?: string | null
          pathway_decision?: Json | null
          permissibility?: string | null
          research_status?: string
          site_area_accepted?: boolean
          site_area_m2?: number | null
          site_area_source?: string | null
          status?: string
          updated_at?: string
          variations?: NonNullable<Json>
          visibility?: string
          zone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sites_active_scenario_fk"
            columns: ["active_scenario_id", "id"]
            isOneToOne: false
            referencedRelation: "scenarios"
            referencedColumns: ["id", "site_id"]
          },
          {
            foreignKeyName: "sites_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_spend_limits: {
        Row: {
          created_at: string
          id: string
          monthly_limit_aud: number | null
          org_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          monthly_limit_aud?: number | null
          org_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          monthly_limit_aud?: number | null
          org_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_spend_limits_org_id_user_id_fkey"
            columns: ["org_id", "user_id"]
            isOneToOne: true
            referencedRelation: "memberships"
            referencedColumns: ["org_id", "user_id"]
          },
        ]
      }
    }
    Views: {
      api_spend: {
        Row: {
          cost_aud: number | null
          month: string | null
          org_id: string | null
          reserved_aud: number | null
          runs: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "api_usage_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      current_rule_packs: {
        Row: {
          org_id: string | null
          pack: Json | null
          pack_id: string | null
          starts_on: string | null
          version: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "rule_pack_versions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      clear_feedback_screenshot: { Args: { p_id: string }; Returns: undefined }
      end_sessions: { Args: { p_user: string }; Returns: number }
      finish_feedback_screenshot: {
        Args: { p_id: string; p_size: number }
        Returns: undefined
      }
      log_event: {
        Args: {
          p_action: string
          p_detail?: Json
          p_entity: string
          p_entity_id?: string
          p_org_id: string
        }
        Returns: string
      }
      mark_feedback_seen: {
        Args: { p_before: string; p_org: string }
        Returns: number
      }
      my_spend_band: { Args: { p_org: string }; Returns: string }
      publish_council_draft: {
        Args: {
          p_draft: string
          p_evidence: Json
          p_note: string
          p_pack: Json
          p_pack_id: string
          p_starts_on: string
          p_updated_at: string
          p_version: number
        }
        Returns: string
      }
      release_spend: { Args: { p_id: string }; Returns: undefined }
      reserve_spend: {
        Args: {
          p_amount_aud: number
          p_kind: string
          p_org: string
          p_run: string
          p_site: string
          p_user: string
        }
        Returns: {
          cap_aud: number
          ok: boolean
          refused_by: string
          spent_aud: number
          usage_id: string
          user_limit_aud: number
          user_spent_aud: number
        }[]
      }
      settle_spend: {
        Args: {
          p_cost_usd: number
          p_id: string
          p_model: string
          p_rate: number
          p_usage: Json
        }
        Returns: number
      }
      spend_band: { Args: { p_org: string }; Returns: string }
      start_feedback_screenshot: {
        Args: { p_id: string; p_mime: string; p_size: number }
        Returns: string
      }
      storage_usage_bytes: { Args: Record<PropertyKey, never>; Returns: number }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
