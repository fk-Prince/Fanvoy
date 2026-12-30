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
        // An account and its profile are one row. The profile columns stay null until the profile is saved.
        Schema::create('users', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('email')->nullable()->unique();
            $table->string('google_id')->nullable()->unique();
            $table->string('apple_id')->nullable()->unique();
            $table->timestampTz('suspended_at')->nullable();

            $table->timestampTz('profile_completed_at')->nullable();
            $table->string('display_name', 60)->nullable();
            $table->date('birth_date')->nullable();
            $table->string('home_city', 80)->nullable();
            $table->char('home_country', 2)->nullable();
            $table->jsonb('languages')->default('[]');
            $table->string('bio', 200)->default('');
            $table->string('style', 20)->nullable();
            $table->string('gender', 20)->nullable();
            $table->string('verification', 20)->default('none');
            $table->string('photo_path')->nullable();
            $table->jsonb('settings')->default('{}');
            $table->timestampsTz(3);
        });

        Schema::create('email_codes', function (Blueprint $table) {
            // A keyed hash of the address, so this table does not list who tried to sign in.
            $table->string('email_hash', 64)->primary();
            $table->string('code_hash');
            $table->unsignedSmallInteger('attempts')->default(0);
            $table->timestampTz('expires_at')->index();
            $table->timestampTz('created_at');
        });

        Schema::create('push_tokens', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
            $table->string('token')->unique();
            $table->string('platform', 10);
            $table->timestampsTz(3);
        });

        Schema::create('identity_checks', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
            $table->string('provider', 40);
            // Only the provider's reference and the outcome. Never a document, a picture or a number from one.
            $table->string('reference')->unique();
            $table->string('status', 20);
            $table->timestampsTz(3);
        });

        DB::statement("ALTER TABLE users ADD CONSTRAINT users_verification CHECK (verification IN ('none', 'provider'))");
    }

    public function down(): void
    {
        foreach (['identity_checks', 'push_tokens', 'email_codes', 'users'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
