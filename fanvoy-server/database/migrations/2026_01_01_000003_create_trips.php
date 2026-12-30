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
        Schema::create('plans', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('concert_id')->constrained()->restrictOnDelete();
            $table->string('status', 20)->default('active');
            $table->string('ticket_status', 20);
            $table->string('ticket_section', 40)->nullable();
            $table->string('origin_city', 80);
            $table->char('origin_country', 2)->nullable();
            $table->date('arrival_date');
            $table->date('departure_date');
            $table->unsignedBigInteger('budget_minor')->nullable();
            $table->char('budget_currency', 3)->nullable();
            $table->jsonb('needs');
            $table->string('room_type', 20)->nullable();
            $table->string('room_gender', 20)->nullable();
            $table->unsignedSmallInteger('age_min');
            $table->unsignedSmallInteger('age_max');
            $table->timestampsTz(3);
            $table->unique(['user_id', 'concert_id']);
            $table->index(['concert_id', 'status']);
        });

        Schema::create('groups', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('concert_id')->index()->constrained()->restrictOnDelete();
            $table->string('name', 60);
            $table->foreignUuid('organizer_id')->constrained('users')->restrictOnDelete();
            $table->unsignedSmallInteger('maximum_members');
            $table->string('status', 20);
            $table->timestampsTz(3);
        });

        Schema::create('memberships', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('group_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
            // Copied from the group so the database itself can refuse a second group for one concert.
            $table->foreignUuid('concert_id')->constrained()->restrictOnDelete();
            $table->string('status', 20);
            $table->string('note', 200)->default('');
            $table->jsonb('history')->default('[]');
            $table->timestampTz('last_read_at', 3)->nullable();
            $table->timestampsTz(3);
            $table->unique(['group_id', 'user_id']);
            $table->index(['user_id', 'status']);
        });

        DB::statement("ALTER TABLE plans ADD CONSTRAINT plans_status CHECK (status IN ('active', 'withdrawn'))");
        DB::statement('ALTER TABLE plans ADD CONSTRAINT plans_dates CHECK (departure_date >= arrival_date)');
        DB::statement('ALTER TABLE plans ADD CONSTRAINT plans_ages CHECK (age_min >= 18 AND age_max >= age_min)');
        DB::statement("ALTER TABLE groups ADD CONSTRAINT groups_status CHECK (status IN ('forming', 'open', 'full', 'closed'))");
        DB::statement('ALTER TABLE groups ADD CONSTRAINT groups_size CHECK (maximum_members BETWEEN 2 AND 6)');
        DB::statement("ALTER TABLE memberships ADD CONSTRAINT memberships_status CHECK (status IN ('requested', 'member', 'declined', 'waitlisted', 'left', 'removed'))");
        DB::statement("CREATE UNIQUE INDEX memberships_one_group_per_concert ON memberships (user_id, concert_id) WHERE status = 'member'");
    }

    public function down(): void
    {
        foreach (['memberships', 'groups', 'plans'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
