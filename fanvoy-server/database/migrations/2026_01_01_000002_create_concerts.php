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
        Schema::create('artists', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 80);
            // Lower case without accents, see App\Support\Plain.
            $table->string('name_plain', 160)->unique();
            $table->jsonb('genres')->default('[]');
            $table->timestampsTz(3);
        });

        Schema::create('favorite_artists', function (Blueprint $table) {
            $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('artist_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('position')->default(0);
            $table->primary(['user_id', 'artist_id']);
        });

        Schema::create('venues', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 80);
            $table->string('city', 80);
            $table->char('country', 2);
            $table->string('time_zone', 64);
            $table->double('latitude');
            $table->double('longitude');
            $table->timestampsTz(3);
        });

        Schema::create('concerts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('title', 120)->nullable();
            $table->foreignUuid('venue_id')->constrained()->restrictOnDelete();
            $table->timestampTz('starts_at', 3);
            $table->timestampTz('ends_at', 3)->index();
            $table->string('status', 20)->default('scheduled');
            $table->string('kind', 20)->default('single');
            $table->string('official_url', 500);
            $table->foreignUuid('added_by')->nullable()->index()->constrained('users')->nullOnDelete();
            $table->boolean('checked')->default(true);
            // Set by a moderator who found the concert to be fake. Kept, so that it cannot be added again.
            $table->timestampTz('removed_at')->nullable();
            $table->timestampsTz(3);
        });

        Schema::create('artist_concert', function (Blueprint $table) {
            $table->foreignUuid('concert_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('artist_id')->constrained()->restrictOnDelete();
            $table->unsignedSmallInteger('position')->default(0);
            $table->primary(['concert_id', 'artist_id']);
            $table->index('artist_id');
        });

        DB::statement("ALTER TABLE concerts ADD CONSTRAINT concerts_status CHECK (status IN ('scheduled', 'postponed', 'cancelled', 'finished'))");
        DB::statement("ALTER TABLE concerts ADD CONSTRAINT concerts_kind CHECK (kind IN ('single', 'festival'))");
        DB::statement('ALTER TABLE concerts ADD CONSTRAINT concerts_order CHECK (ends_at > starts_at)');
    }

    public function down(): void
    {
        foreach (['artist_concert', 'concerts', 'venues', 'favorite_artists', 'artists'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
