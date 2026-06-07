import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://yfbrhxnpqcrmjjvyiahu.supabase.co';
const supabaseKey =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlmYnJoeG5wcWNybWpqdnlpYWh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAzNzY3MjQsImV4cCI6MjA5NTk1MjcyNH0.xr-hLcbUAsx47bsng1naB6Mylf-lToZYCqMzSmm4YYU';

export const supabase = createClient(supabaseUrl, supabaseKey);

