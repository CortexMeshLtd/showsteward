Feature: Opening a set-up file

  @screen @32b/import-as-new-profile
  Scenario: I see what is in a set-up file before it comes in, and what came in
    Given I have the file "My set-up.showsteward-profile", with:
      | what                      | is                                              |
      | Exported                  | Wednesday 9 December 2026                       |
      | Quotes                    | 3                                               |
      | Chat filters              | Links                                           |
      | Animations not on this PC | 1                                               |
      | Files not on this PC      | 1                                               |
      | A command's step          | a web request to https://board.example.com/hook |
    When I open the Backups and moving page
    And I press "Choose a file…"
    And I choose the file "My set-up.showsteward-profile"
    Then I am asked "Import My set-up.showsteward-profile?"
    And the page says:
      | words                                                                                               |
      | exported on Wednesday 9 December 2026                                                               |
      | It will be added as a new profile called "My set up"                                                |
      | What its commands and rules can do besides chat, sounds and your overlay                            |
      | Send a web request to "https://board.example.com/hook", once you have checked it in the rule editor |
      | 1 of its steps does nothing until you have opened and checked it.                                   |
    And "Also bring in the settings every profile shares" is off
    And "Quotes and viewer points, with viewers' names" is on
    When I answer "Cancel"
    Then "Import My set-up.showsteward-profile?" closes
    And "My set up" isn't in the list
    When I press "Choose a file…"
    And I choose the file "My set-up.showsteward-profile"
    And I answer "Import"
    And 5 seconds pass
    Then I am told "Imported as a new profile: My set up"
    And I am told "1 animation added, 1 file added."

  @core @shell/import-leaves-my-profile @shell/import-starts-nothing @shell/same-file-twice @shell/files-arrive-on-another-pc @shell/files-not-added-twice
  Scenario: A set-up file comes in beside what I have, as often as I bring it in
    Given the profile "Main" is in use
    And I have the file "Friday-night", with:
      | what      | is                                                    |
      | Animation | Confetti, which plays the sound Chime                 |
      | File      | Chime                                                 |
      | Running   | a goal, a poll and a timer, in the settings it shares |
    When I import the file "Friday-night", with:
      | what                          | is |
      | Settings every profile shares | on |
    Then there is a profile "Friday night"
    And 1 animation and 1 file are added
    And the animation "Confetti" plays "Chime"
    And the profile "Main" is in use
    And the profile "Main" is as I left it
    And no alert plays
    And nothing is said in chat
    And no goal, poll or timer is running
    When I import the file "Friday-night"
    Then there is a profile "Friday night 2"
    And there is a profile "Friday night"
    And 0 animations and 0 files are added
    And the animation "Confetti" is as I left it
    When I switch to the profile "Friday night"
    Then there is a timer on my overlay, and it isn't running

  @core @shell/shared-settings-only-when-ticked @shell/quotes-and-points-when-ticked
  Scenario Outline: What would replace something of mine comes in only when I tick it
    Given my settings are:
      | setting | is |
      | Links   | on |
    And I have the quote "Mine"
    And Kettle_Kat has 100 Coins
    And I have the file "Friday-night", with:
      | what                    | is     |
      | Links                   | off    |
      | Quotes                  | Theirs |
      | The Coins of Kettle_Kat | 250    |
    When I import the file "Friday-night", with:
      | what                                               | is       |
      | Settings every profile shares                      | <shared> |
      | Quotes and viewer points, with your viewers' names | <quotes> |
    Then "Links" is <links>
    And my quotes are:
      | words   |
      | <quote> |
    And Kettle_Kat has <coins> Coins

    Examples:
      | shared | quotes | links | quote  | coins |
      | off    | on     | on    | Theirs | 250   |
      | on     | off    | off   | Mine   | 100   |

  @core @shell/put-back-what-an-import-replaced @shell/restore-only-one-part
  Scenario: I put back one thing an import replaced, and leave the rest
    Given my settings are:
      | setting                | is  |
      | Links                  | on  |
      | Try new features early | off |
    And I have the file "Friday-night", with:
      | what                   | is  |
      | Links                  | off |
      | Try new features early | on  |
    When I import the file "Friday-night", with:
      | what                          | is |
      | Settings every profile shares | on |
    Then my settings are:
      | setting                | is  |
      | Links                  | off |
      | Try new features early | on  |
    When I make the quote "Said since"
    And I restore only "Chat filters" from the backup "Taken before an import"
    Then my settings are:
      | setting                | is |
      | Links                  | on |
      | Try new features early | on |
    And my quotes are:
      | words      |
      | Said since |

  @core @shell/roles-that-come-with-a-file
  Scenario: A role in the file never lets my own people in
    Given Rookwood has the role "crew"
    And I have the file "Friday-night", with:
      | what    | is                        |
      | Role    | Crew                      |
      | Command | !vault, for the role Crew |
    When I import the file "Friday-night"
    Then there is a role "Crew 2"
    And nobody has the role "Crew 2"
    When I switch to the profile "Friday night"
    And Rookwood says "!vault" in chat
    Then nothing is said in chat

  @core @shell/steps-from-a-file-wait
  Scenario: A step that reaches out of ShowSteward waits until I have looked at it
    Given I have the file "Friday-night", with:
      | what    | is                                                      |
      | Command | !board, a web request to https://board.example.com/hook |
    When I import the file "Friday-night"
    And I switch to the profile "Friday night"
    And Kettle_Kat says "!board" in chat
    Then no web request is sent
    And the command "!board" has:
      | what   | is                                |
      | Step 1 | waits for me to open and check it |

  @core @shell/set-up-file-refused @shell/set-up-file-that-has-to-wait
  Scenario Outline: A file that can't come in changes nothing and leaves nothing behind
    Given I have the file "Friday-night", with:
      | what      | is       |
      | Animation | Confetti |
      | Files     | <files>  |
    And <what is so>
    When I import the file "Friday-night"
    Then I am told "<words>"
    And my profiles, animations, files and settings are as I left them
    And nothing from the file "Friday-night" is left on my PC

    Examples:
      | files               | what is so                                          | words                                                                                                |
      | a sound             | the animation in the file "Friday-night" is damaged | That file can't be used. It is damaged.                                                              |
      | 300 MB of nothing   | the file "Friday-night" is small                    | That file can't be used. It unpacks to far more than a file of its size should.                      |
      | a sound             | my set-up can't be backed up                        | Could not back up                                                                                    |
      | a video of 40 MB    | my disk has 12 MB free                              | There isn't room for the files in it: they need about 160 MB and 12 MB is free. Nothing was changed. |
      | a video and a sound | I am live                                           | Nothing was changed. Import it after your stream.                                                    |
