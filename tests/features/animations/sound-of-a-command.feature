Feature: The sound of a command's animation

  @screen @7a/play-step-sound
  Scenario: Choose its sound, and listen to it myself
    Given "!hype" plays the animation "Hype burst"
    And I added the file "Goat scream"
    And I have the command "!hype" open
    When I open "Play"
    Then "Sound" is set to "Airhorn (comes with the animation)"
    And "Volume" is beside "Listen"
    When I set "Sound" to "Whoosh"
    And I press "Listen"
    Then only "Whoosh" is playing
    And viewers hear nothing
    When I set "Sound" to "Choose a file…"
    And I press "Cancel"
    Then "Sound" is set to "Whoosh"
    When I set "Sound" to "Choose a file…"
    And I choose the file "Goat scream"
    Then "Sound" is set to "Goat scream"
    When I set "Sound" to "No sound"
    Then I can't press "Listen"

  @core @7a/whoosh-in-place @7a/no-sound-or-own-file @7a/animation-sound-again
  Scenario Outline: The sound I chose plays in place of its own
    Given music is playing
    And I added the file "Goat scream"
    And I have the command "!hype", with:
      | what      | is         |
      | Animation | Hype burst |
      | Sound     | <before>   |
    When I change the command "!hype" to have:
      | what  | is      |
      | Sound | <sound> |
    And Kettle_Kat says "!hype" in chat
    Then the animation "Hype burst" plays with:
      | what  | is      |
      | Sound | <heard> |
    And the music is <music> while it plays

    Examples:
      | before                             | sound                              | heard       | music             |
      | Airhorn (comes with the animation) | Whoosh                             | Whoosh      | lowered           |
      | Airhorn (comes with the animation) | Goat scream                        | Goat scream | lowered           |
      | Airhorn (comes with the animation) | No sound                           | none        | as loud as before |
      | Whoosh                             | Airhorn (comes with the animation) | Airhorn     | lowered           |

  @core @animations/chosen-sound-over-its-own
  Scenario: It plays in place of the sound in an animation of mine too
    Given I have the animation "Party", with:
      | what  | is      |
      | Sound | Airhorn |
    And I have the command "!party", with:
      | what      | is     |
      | Animation | Party  |
      | Sound     | Whoosh |
    When Kettle_Kat says "!party" in chat
    Then the animation "Party" plays with:
      | what  | is     |
      | Sound | Whoosh |

  @by-hand @to-build @animations/hear-a-commands-sound
  Scenario: I can really hear it on my stream
    Given I am live
    And I have the command "!hype", with:
      | what      | is         |
      | Animation | Hype burst |
      | Sound     | Whoosh     |
    When I say "!hype" in chat
    Then I hear Whoosh on my stream's sound
