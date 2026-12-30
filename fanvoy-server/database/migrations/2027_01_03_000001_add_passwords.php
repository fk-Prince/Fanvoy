<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Only a hash. Null for people who sign in with Google or Apple, and for accounts from before there were passwords. */
    public function up(): void
    {
        Schema::table('users', fn (Blueprint $table) => $table->string('password')->nullable());
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('password'));
    }
};
