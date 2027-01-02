Feature: Saving my set-up to a file

  @screen @32b/export-needs-a-part @32b/sound-and-picture-files
  Scenario Outline: I choose what goes in the file, and where it goes
    Given my alerts use "<what they use>"
    When I open the Backups and moving page
    And I press "Export…"
    Then these are on:
      | part                                                            |
      | Alerts, commands, rewards and rules                             |
      | Overlays and your own animations                                |
      | Quotes and viewer points, with your viewers' names              |
      | OBS, the mixer, music, updates and ShowSteward's other settings |
    And the page says "Never included: your Twitch sign-in, other sign-ins and keys, and your music, its folders and labels."
    And "Sound and picture files these use" says "<words>"
    And I <can> turn on "Sound and picture files these use"
    When I turn off 3 of the 4 parts
    Then I can press "Export"
    When I turn off the last part
    Then I can't press "Export"
    When I turn on all 4 parts
    And I press "Export"
    And I save it in the folder "Desktop" as "My set-up"
    Then I am told "Saved My set-up.showsteward-profile"
    And I am told "Desktop"

    Examples:
      | what they use                     | words            | can   |
      | sounds that come with ShowSteward | none of your own | can't |
      | one sound of my own of 640 KB     | 1 file · 640 KB  | can   |

  @core @32b/import-other-settings @shell/no-viewers-when-not-ticked
  Scenario: A file holds only the parts I ticked
    Given I have the alert "follow"
    And I have the command "!lurk"
    And I have the animation "Confetti", with:
      | what  | is                      |
      | Sound | Chime, a file of my own |
    And I have the quote "Go on then, Kettle_Kat"
    And Kettle_Kat has 100 Coins
    And Kettle_Kat said "!lurk" in chat
    And I have the folder "My music"
    When I save my set-up to the file "Settings", with only "OBS, the mixer, music, updates and ShowSteward's other settings"
    Then the file "Settings" has:
      | what                                                            |
      | OBS, the mixer, music, updates and ShowSteward's other settings |
    And the file "Settings" has none of these:
      | words     |
      | my alerts |
      | my quotes |
      | My music  |
      | Confetti  |
      | Chime     |
    When I save my set-up to the file "No viewers", without "Quotes and viewer points, with your viewers' names"
    Then the file "No viewers" has:
      | what                   |
      | the command !lurk      |
      | the animation Confetti |
      | the file Chime         |
    And the file "No viewers" has none of these:
      | words      |
      | Kettle_Kat |

  @core @shell/never-in-a-set-up-file
  Scenario: What is private never leaves in the file, even with every part ticked
    Given I have the command "!lurk"
    And I have the quote "Go on then, Kettle_Kat"
    And Kettle_Kat has 100 Coins
    And I have used all of these:
      | secret                              |
      | a Twitch sign-in                    |
      | a password for OBS                  |
      | a key in a rule's web request       |
      | the address of a Discord webhook    |
      | music folders with labels of my own |
    When I save my set-up to the file "Everything"
    Then the file "Everything" has:
      | what                   |
      | the command !lurk      |
      | Kettle_Kat's 100 Coins |
      | Go on then, Kettle_Kat |
    And the file "Everything" has none of these:
      | words                               |
      | a Twitch sign-in                    |
      | a password for OBS                  |
      | a key in a rule's web request       |
      | the address of a Discord webhook    |
      | music folders with labels of my own |
