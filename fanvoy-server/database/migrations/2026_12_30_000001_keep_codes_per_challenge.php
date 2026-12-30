<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** One row for each time a code was asked for, instead of one per address. */
    public function up(): void
    {
        // Codes live ten minutes. Whoever is signing in right now asks for a new one.
        DB::table('email_codes')->delete();
        Schema::table('email_codes', function (Blueprint $table) {
            $table->dropPrimary();
            $table->index('email_hash');
            $table->string('challenge_hash', 64)->primary();
        });
    }

    public function down(): void
    {
        DB::table('email_codes')->delete();
        Schema::table('email_codes', function (Blueprint $table) {
            $table->dropColumn('challenge_hash');
            $table->dropIndex(['email_hash']);
            $table->primary('email_hash');
        });
    }
};
