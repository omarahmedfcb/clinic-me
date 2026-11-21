-- Ruled 2026-11-20: the stored Latin search key never keeps a lone "al" or "el". "Al Sayed" beside "El Sayed" left a bare "al" in every
-- «السيد» patient's key, and «على» (searched as "ali") matched it. Rebuilt once, word order kept, exactly as latinSearchKey now builds it.
SELECT set_config('app.current_actor_id', system_actor_id()::text, false);
UPDATE patients
   SET name_search_latin = NULLIF(array_to_string(ARRAY(
         SELECT word FROM unnest(string_to_array(name_search_latin, ' ')) WITH ORDINALITY AS t(word, n)
          WHERE word NOT IN ('al', 'el') ORDER BY n), ' '), '')
 WHERE ' ' || name_search_latin || ' ' LIKE '% al %' OR ' ' || name_search_latin || ' ' LIKE '% el %';
SELECT set_config('app.current_actor_id', '', false);
