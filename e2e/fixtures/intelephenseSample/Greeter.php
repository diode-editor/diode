<?php

namespace App;

/**
 * Builds greetings.
 */
class Greeter
{
    /**
     * Returns a greeting for the name.
     */
    public function greet(string $name): string
    {
        return "Hello, " . $name;
    }

    public function farewell(string $name): string
    {
        return "Bye, " . $name;
    }
}
