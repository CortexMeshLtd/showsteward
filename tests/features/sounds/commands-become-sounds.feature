Feature: Commands that only play a sound become sounds

  @core @82/command-becomes-sound @sounds/moved-only-once
  Scenario: They are moved once, the first time this version starts
    Given I have these commands, which play a sound:
      | name      | and also                 | who can use it | wait | volume | switched |
      | !air_horn |                          | Everyone       | 45 s | 80%    | On       |
      | !rimshot  |                          | Subs           | 30 s | 35%    | Off      |
      | !reply    | Reply in chat            | Everyone       | 30 s | 80%    | On       |
      | !party    | Play an animation        | Everyone       | 30 s | 80%    | On       |
      | !tts      | Read aloud               | Everyone       | 30 s | 80%    | On       |
      | !thanks   | Run when someone follows | Everyone       | 30 s | 80%    | On       |
      | !hello    | Check that they are new here| Everyone       | 30 s | 80%    | On       |
    When this version of ShowSteward starts for the first time
    Then my sounds are:
      | name      | wait | volume | switched | note                                                                |
      | #air-horn | 45 s | 80%    | On       | Same wait, 45 s. Free.                                              |
      | #rimshot  | 30 s | 35%    | Off      | Was for Subs; sounds are for everyone. It was off, so it stays off. |
    And my commands are:
      | name    |
      | !reply  |
      | !party  |
      | !tts    |
      | !thanks |
      | !hello  |
    And Activity says "2 commands that only played a sound became sounds"
    When I make the command "!boo", with:
      | what         | is      |
      | Play a sound | boo.wav |
    And ShowSteward restarts
    Then I have the command "!boo"

  @core @sounds/one-command-moved
  Scenario: One command that is moved by itself is said as one
    Given I have these commands, which play a sound:
      | name | who can use it | wait | switched |
      | !boo | Everyone       | 30 s | On       |
    When this version of ShowSteward starts for the first time
    Then Activity says "1 command that only played a sound became a sound"

  @screen @sounds/moved-note
  Scenario Outline: "Got it" on the <page> page takes the note away on both pages
    Given my commands were moved to Sounds
    When I open the <other> page
    Then the page has the note about what became of my commands
    When I open the <page> page
    Then the page has the note about what became of my commands
    When I press "Got it"
    And I open the <other> page
    Then the page doesn't have the note about what became of my commands

    Examples:
      | page     | other    |
      | Sounds   | Commands |
      | Commands | Sounds   |

  @screen @sounds/make-it-a-sound
  Scenario: Make it a sound fills in the editor for me
    Given I have the command "!boo", with:
      | what         | is                     |
      | Play a sound | boo.wav, at 60% volume |
      | Cooldown     | 20 seconds             |
    When I open the command "!boo"
    Then the page says "This command only plays a sound"
    When I press "Make it a sound"
    Then these say:
      | what                        | says    |
      | Name, without the #         | boo     |
      | The sound or video          | boo.wav |
      | Volume                      | 60%     |
      | Wait between plays, seconds | 20      |
    And ShowSteward isn't asked to do anything

  @core @sounds/added-sound-replaces-command
  Scenario: Adding the sound deletes the command
    Given I have the command "!boo", with:
      | what         | is      |
      | Play a sound | boo.wav |
    When I make the command "!boo" a sound
    Then I am told "#boo added, and the command !boo was deleted."
    And there is no command "!boo"
