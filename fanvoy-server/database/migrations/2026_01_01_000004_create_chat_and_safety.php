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
        Schema::create('messages', function (Blueprint $table) {
            // Chosen by the sender's app, so that sending again after a lost answer stores it once.
            $table->uuid('id')->primary();
            $table->foreignUuid('group_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('sender_id')->index()->constrained('users')->cascadeOnDelete();
            $table->text('text');
            $table->timestampTz('sent_at', 3);
            $table->timestampsTz(3);
            $table->index(['group_id', 'sent_at', 'id']);
        });

        Schema::create('meeting_points', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('group_id')->unique()->constrained()->cascadeOnDelete();
            $table->foreignUuid('set_by')->constrained('users')->cascadeOnDelete();
            $table->string('place', 120);
            $table->timestampTz('at', 3);
            $table->string('note', 200)->default('');
            $table->double('latitude')->nullable();
            $table->double('longitude')->nullable();
            $table->timestampsTz(3);
        });

        Schema::create('blocks', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('blocker_id')->constrained('users')->cascadeOnDelete();
            $table->foreignUuid('blocked_id')->index()->constrained('users')->cascadeOnDelete();
            $table->timestampsTz(3);
            $table->unique(['blocker_id', 'blocked_id']);
        });

        Schema::create('reports', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('reporter_id')->nullable()->index()->constrained('users')->nullOnDelete();
            $table->string('target_type', 20);
            $table->string('target_id', 60);
            $table->string('reason', 20);
            $table->text('details')->default('');
            // What a moderator needs to see even if the message is deleted later. Encrypted.
            $table->text('evidence')->nullable();
            $table->string('status', 20)->default('received')->index();
            $table->timestampsTz(3);
            $table->index(['target_type', 'target_id']);
        });

        Schema::create('admins', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 80);
            $table->string('email')->unique();
            $table->string('password');
            $table->rememberToken();
            $table->timestampsTz(3);
        });

        Schema::create('moderation_actions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('admin_id')->nullable()->constrained()->nullOnDelete();
            $table->string('action', 40);
            $table->string('target_type', 20);
            $table->string('target_id', 60);
            $table->text('note')->default('');
            $table->timestampsTz(3);
            $table->index(['target_type', 'target_id']);
        });

        DB::statement("ALTER TABLE reports ADD CONSTRAINT reports_status CHECK (status IN ('received', 'reviewing', 'closed'))");
        DB::statement('ALTER TABLE blocks ADD CONSTRAINT blocks_other CHECK (blocker_id <> blocked_id)');
    }

    public function down(): void
    {
        foreach (['moderation_actions', 'admins', 'reports', 'blocks', 'meeting_points', 'messages'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
