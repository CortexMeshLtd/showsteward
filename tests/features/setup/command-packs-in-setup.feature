Feature: Adding some chat commands in setup

  @screen @47/commands-counted-and-links @setup/packs-button-counts @setup/enter-adds-the-packs
  Scenario: The button counts what would really be added
    Given I have just installed ShowSteward
    When I come to "Add some chat commands" in setup
    Then the packs are:
      | pack                   | is  |
      | Command reactions      | on  |
      | Useful replies         | on  |
      | Looking after yourself | off |
    And "!commands" says "already there"
    And I can press "Add 9 commands"
    When I press "Useful replies"
    Then I can press "Add 5 commands"
    And the page has no "Discord invite"
    When I press "Command reactions"
    Then I can press "Continue"
    When I press "Useful replies"
    Then I can press "Add 4 commands"
    When I press "Command reactions"
    And I type "discord.gg/cosy" in "Discord invite"
    And I press the key "Enter"
    Then I am told "Added 9 commands: !hype, !gg, !clap, !fail, !wave, !lurk, !uptime, !discord and !socials"
    And setup is at "Is your stream family friendly?"

  @screen @47/added-shown-unticked @setup/packs-never-twice
  Scenario: Packs I have added say so, and aren't added again
    Given I added the pack "Command reactions"
    And I added the pack "Useful replies"
    When I come to "Add some chat commands" in setup
    Then these say:
      | what              | says  |
      | Command reactions | Added |
      | Useful replies    | Added |
    And I can't press "Command reactions"
    And I can't press "Useful replies"
    And I can press "Looking after yourself"
    When I press "Continue"
    Then setup is at "Is your stream family friendly?"
    And ShowSteward isn't asked to "Add these commands"

  @screen @setup/commands-i-already-have
  Scenario Outline: The commands I already have are named
    Given I have <many> commands of my own
    And I added the pack "Command reactions"
    When I come to "Add some chat commands" in setup
    Then the page says "You already have these. They stay as they are."
    And the page names 12 of my commands
    And <the rest>

    Examples:
      | many | the rest                    |
      | 12   | the page doesn't say "more" |
      | 35   | the page says "and 23 more" |

  @screen @47/packs-dialog-same-list
  Scenario: The Commands page adds from the same packs
    Given I added the pack "Command reactions"
    And I added the pack "Useful replies"
    And I deleted the command "!fail"
    When I open the Commands page
    And I choose "Add from a pack" in the menu of "New command"
    Then the packs say:
      | pack              | says                   |
      | Command reactions | 4 of 5 already added   |
      | Useful replies    | All 5 already added    |
    And I can press "Import a pack file"
    When I press "Looking after yourself"
    And I press "Add 3 commands"
    Then I am told "Added 3 commands: !fail, !hydrate and !stretch"

  @core @47/packs-added @setup/reaction-plays @47/socials-switched-off @setup/packs-add-what-is-missing
  Scenario: The commands work in my chat, and only what is missing is added later
    Given I have just installed ShowSteward
    And I sign in to Twitch as "MyChannel"
    When I add these packs in setup:
      | pack              | Discord invite  | Where else to find you |
      | Command reactions |                 |                        |
      | Useful replies    | discord.gg/cosy |                        |
    And Kettle_Kat says "!discord" in chat
    Then ShowSteward says "Come and say hello on Discord: discord.gg/cosy" in chat
    And the command "!socials" has:
      | what          | is                                              |
      | On            | no                                              |
      | Reply in chat | You can find me here too: your links go here    |
    When Rookwood says "!gg" in chat
    Then the animation "GG stamp" plays
    When I delete the command "!fail"
    And I add these packs in setup:
      | pack                   |
      | Command reactions      |
      | Looking after yourself |
    Then my commands are:
      | name     |
      | !hype    |
      | !gg      |
      | !clap    |
      | !wave    |
      | !lurk    |
      | !uptime  |
      | !discord |
      | !socials |
      | !fail    |
      | !hydrate |
      | !stretch |

  @core @47/error-part-way @setup/packs-tried-again
  Scenario: There is only room for some of them, so I make room and try again
    Given I have 197 commands
    When I add these packs in setup:
      | pack              |
      | Command reactions |
    Then I have 200 commands
    And I am told "!hype, !gg and !clap were added, then it stopped. ShowSteward keeps at most 200 commands."
    When I delete 2 of my other commands
    And I press "Try again"
    Then I have 200 commands
    And each command of the pack "Command reactions" is here once

  @by-hand @to-build @setup/packs-in-my-real-chat
  Scenario: The commands answer in my real chat
    Given I added the packs in setup with my real Discord invite
    When I type "!discord" and "!gg" in my channel's chat on Twitch
    Then my invite is posted and the "!gg" animation plays in OBS

  @core @setup/socials-with-my-links
  Scenario: !socials is on once I say where else to find me
    When I add these packs in setup:
      | pack           | Discord invite | Where else to find you |
      | Useful replies |                | YouTube: somebody      |
    Then the command "!socials" has:
      | what          | is                                        |
      | On            | yes                                       |
      | Reply in chat | You can find me here too: YouTube: somebody |
    And the command "!discord" has:
      | what | is |
      | On   | no |
