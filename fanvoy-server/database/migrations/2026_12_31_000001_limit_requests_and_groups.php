<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Counted apart from `history`, which no longer keeps everything.
        Schema::table('memberships', function (Blueprint $table) {
            $table->unsignedInteger('times_requested')->default(0);
            $table->unsignedInteger('times_declined')->default(0);
            $table->timestampTz('declined_at', 3)->nullable();
        });
        DB::statement(<<<'SQL'
            UPDATE memberships SET
                times_requested = (SELECT count(*) FROM jsonb_array_elements(history) h WHERE h->>'status' = 'requested'),
                times_declined = (SELECT count(*) FROM jsonb_array_elements(history) h WHERE h->>'status' = 'declined'),
                declined_at = (SELECT max((h->>'at')::timestamptz) FROM jsonb_array_elements(history) h WHERE h->>'status' = 'declined')
            SQL);
        // As App\Models\Membership::shortened(): the newest 20, the last removal, the last time as a member and how it ended.
        DB::statement(<<<'SQL'
            UPDATE memberships m SET history = (
                WITH h AS (SELECT value, n FROM jsonb_array_elements(m.history) WITH ORDINALITY AS e(value, n)),
                    last AS (SELECT max(n) FILTER (WHERE value->>'status' = 'member') AS member, max(n) FILTER (WHERE value->>'status' = 'removed') AS removed FROM h)
                SELECT jsonb_agg(value ORDER BY n) FROM h, last
                WHERE n > jsonb_array_length(m.history) - 20 OR n IN (last.member, last.member + 1, last.removed)
            ) WHERE jsonb_array_length(history) > 20
            SQL);

        // That someone did something and when, never with whom. Kept for a day. See App\Support\DailyLimit.
        Schema::create('daily_actions', function (Blueprint $table) {
            $table->id();
            $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
            $table->string('kind', 20);
            $table->timestampTz('created_at', 3);
            $table->index(['user_id', 'kind', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('daily_actions');
        Schema::table('memberships', fn (Blueprint $table) => $table->dropColumn(['times_requested', 'times_declined', 'declined_at']));
    }
};
