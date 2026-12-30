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
        Schema::table('messages', function (Blueprint $table) {
            // At most one photo or video. The paths are on the private disk and never leave the server.
            $table->string('media_kind', 10)->nullable();
            $table->string('media_path', 120)->nullable()->index();
            $table->string('media_poster_path', 120)->nullable()->index();
            $table->unsignedInteger('media_width')->nullable();
            $table->unsignedInteger('media_height')->nullable();
            $table->unsignedInteger('media_duration_ms')->nullable();
            $table->timestampTz('pinned_at', 3)->nullable();
            $table->foreignUuid('pinned_by')->nullable()->index()->constrained('users')->nullOnDelete();
            $table->index(['group_id', 'pinned_at']);
        });
        DB::statement("ALTER TABLE messages ADD CONSTRAINT messages_media CHECK (
            (media_kind IS NULL AND media_path IS NULL AND media_poster_path IS NULL AND text <> '')
            OR (media_kind IN ('photo', 'video') AND media_path IS NOT NULL AND media_width > 0 AND media_height > 0))");

        Schema::create('message_reactions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('message_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('user_id')->index()->constrained('users')->cascadeOnDelete();
            $table->string('emoji', 16);
            $table->timestampsTz(3);
            $table->unique(['message_id', 'user_id']);
        });

        // The same files as the message has. A file stays as long as a message or a report still names it.
        Schema::table('reports', function (Blueprint $table) {
            $table->string('media_path', 120)->nullable()->index();
            $table->string('media_poster_path', 120)->nullable()->index();
        });
    }

    /** Leaves the files in storage/app/private/chat behind: nothing names them any more, and the older cleanup does not look there. */
    public function down(): void
    {
        Schema::table('reports', fn (Blueprint $table) => $table->dropColumn(['media_path', 'media_poster_path']));
        Schema::dropIfExists('message_reactions');
        DB::statement('ALTER TABLE messages DROP CONSTRAINT messages_media');
        DB::table('messages')->where('text', '')->delete();
        Schema::table('messages', fn (Blueprint $table) => $table->dropColumn([
            'media_kind', 'media_path', 'media_poster_path', 'media_width', 'media_height', 'media_duration_ms', 'pinned_at', 'pinned_by',
        ]));
    }
};
