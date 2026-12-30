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
        Schema::table('admins', function (Blueprint $table) {
            $table->string('role', 20)->default('moderator');
            $table->timestampTz('deactivated_at', 3)->nullable();
            $table->timestampTz('last_seen_at', 3)->nullable();
        });
        DB::statement("ALTER TABLE admins ADD CONSTRAINT admins_role CHECK (role IN ('owner', 'moderator'))");
        // Until now there was one kind. Without an owner nobody could invite anyone.
        DB::statement("UPDATE admins SET role = 'owner'");

        // For the admin website. Apart from the tokens of phones, so that neither ever opens the other's addresses.
        Schema::create('admin_tokens', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('admin_id')->index()->constrained()->cascadeOnDelete();
            $table->string('token_hash', 64)->unique();
            $table->timestampTz('last_used_at', 3);
            $table->timestampTz('expires_at', 3)->index();
            $table->timestampsTz(3);
        });

        Schema::create('admin_invitations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('email')->index();
            $table->string('role', 20);
            $table->string('code_hash', 64)->unique();
            $table->foreignUuid('invited_by')->nullable()->constrained('admins')->nullOnDelete();
            $table->timestampTz('expires_at', 3)->index();
            // Used or withdrawn.
            $table->timestampTz('ended_at', 3)->nullable();
            $table->timestampsTz(3);
        });
        DB::statement("ALTER TABLE admin_invitations ADD CONSTRAINT admin_invitations_role CHECK (role IN ('owner', 'moderator'))");

        // What the lists and the statistics of the website go through.
        Schema::table('users', fn (Blueprint $table) => $table->index(['created_at', 'id']));
        DB::statement('CREATE INDEX users_suspended ON users (suspended_at) WHERE suspended_at IS NOT NULL');
        Schema::table('groups', fn (Blueprint $table) => $table->index(['created_at', 'id']));
        Schema::table('messages', fn (Blueprint $table) => $table->index('sent_at'));
        Schema::table('reports', fn (Blueprint $table) => $table->index('created_at'));
        Schema::table('concerts', fn (Blueprint $table) => $table->index(['starts_at', 'id']));
        Schema::table('moderation_actions', function (Blueprint $table) {
            $table->index(['created_at', 'id']);
            $table->index(['admin_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::table('moderation_actions', function (Blueprint $table) {
            $table->dropIndex(['created_at', 'id']);
            $table->dropIndex(['admin_id', 'created_at']);
        });
        Schema::table('concerts', fn (Blueprint $table) => $table->dropIndex(['starts_at', 'id']));
        Schema::table('reports', fn (Blueprint $table) => $table->dropIndex(['created_at']));
        Schema::table('messages', fn (Blueprint $table) => $table->dropIndex(['sent_at']));
        Schema::table('groups', fn (Blueprint $table) => $table->dropIndex(['created_at', 'id']));
        DB::statement('DROP INDEX users_suspended');
        Schema::table('users', fn (Blueprint $table) => $table->dropIndex(['created_at', 'id']));
        Schema::dropIfExists('admin_invitations');
        Schema::dropIfExists('admin_tokens');
        Schema::table('admins', fn (Blueprint $table) => $table->dropColumn(['role', 'deactivated_at', 'last_seen_at']));
    }
};
