Feature: Switching to another profile

  @core @32b/switch-profile @shell/backup-before-switching @shell/shared-by-every-profile
  Scenario: Each profile keeps its own things, and shares the rest
    Given I have the profile "Main"
    And the profile "Charity weekend" is in use
    And the counter "Charity total" is at 12
    And I have the command "!donate"
    And the theme "Bramble" is on stream
    And I am signed in to Twitch
    And I have 3 music folders
    When I switch to the profile "Main"
    Then the profile "Main" is in use
    And my alerts, commands and overlay are those of "Main"
    And there is no counter "Charity total"
    And I am signed in to Twitch
    And I have 3 music folders
    And the newest backup says "Taken before switching profile"
    And the newest backup has the counter "Charity total"
    When I switch to the profile "Charity weekend"
    Then the counter "Charity total" is at 12

  @screen @32b/switch-profile-while-live
  Scenario: Switching while I am live asks first
    Given I am live
    And I have these profiles:
      | name            | in use |
      | Main            | no     |
      | Charity weekend | yes    |
    When I open the Backups and moving page
    And I choose "Main"
    Then I am asked "Switch to Main now?"
    When I answer "Cancel"
    Then "Charity weekend" is chosen
    When I choose "Main"
    And I answer "Switch now"
    Then I am told "Now using Main"
    And "Main" is chosen

  @core @shell/switching-says-what-stops
  Scenario Outline: The question names everything that stops
    Given I have the profile "Main"
    And the profile "Charity weekend" is in use
    And <what is going on>
    When I switch to the profile "Main"
    Then I am asked "Switch to Main now?"
    And the question says "<words>"
    And the question says "A backup of your set-up now is taken first."
    And the profile "Charity weekend" is in use

    Examples:
      | what is going on                                              | words                                                                          |
      | I am live                                                     | You're live, so viewers see the change at once.                                |
      | the running order "Minecraft night" is running                | The running order Minecraft night stops.                                       |
      | 2 people paid 20 Coins each to enter the giveaway "Pin badge" | The giveaway Pin badge is cancelled. Nobody wins. 40 Coins go back to 2 people |
      | a heist is on, with bets                                      | The heist is called off, and everyone's bets go back.                          |
      | a backup is being made                                        | The backup being made now stops. The next one is made as planned.              |

  @core @shell/started-while-it-asked
  Scenario: Something that started since is asked about too
    Given I have the profile "Main"
    And the profile "Charity weekend" is in use
    And a heist is on, with bets
    When I switch to the profile "Main"
    Then I am asked "Switch to Main now?"
    When the giveaway "Pin badge" starts
    And I answer "Switch now"
    Then I am asked "Switch to Main now?"
    And the question says "Pin badge"
    And the profile "Charity weekend" is in use
    And a heist is on, with bets
    And the giveaway "Pin badge" is running

  @core @shell/no-switching-now @shell/switch-that-cant-be-saved
  Scenario Outline: I can't switch in the middle of some things
    Given I have the profile "Main"
    And the profile "Charity weekend" is in use
    And <what is so>
    When I switch to the profile "Main"
    Then I am told "<words>"
    And the profile "Charity weekend" is in use
    And the profile "Charity weekend" is as I left it

    Examples:
      | what is so                          | words                                                                                                                            |
      | I started a rehearsal               | End the rehearsal first: what it puts back when it ends belongs to the set-up in use.                                            |
      | a command pack is still being added | Something is still being added to your set-up, such as a command pack or animations. Wait until it has finished, then try again. |
      | my disk is full                     | Main was not switched to, and nothing changed                                                                                    |

  @core @shell/already-using-it
  Scenario: Choosing the one I am using does nothing
    Given I am live
    And the profile "Main" is in use
    When I switch to the profile "Main"
    Then I am told "Main is in use already."
    And I am not asked anything
    And no backup is taken

  @core @shell/closed-while-switching
  Scenario: ShowSteward closes in the middle of switching
    Given I have the profile "Main"
    And the profile "Charity weekend" is in use
    And I have the command "!donate"
    And the theme "Bramble" is on stream
    When I switch to the profile "Main"
    And ShowSteward crashes before it has finished
    And I start ShowSteward
    Then the profile "Charity weekend" is in use
    And the profile "Charity weekend" is as I left it
    And I am told "ShowSteward closed while switching to Main, so Charity weekend is in use, as it was before."

  @core @shell/viewers-see-the-other-profile
  Scenario: Viewers see the other profile's overlay
    Given my overlay is open in OBS
    And the profile "Main" has the theme "Marquee"
    And the profile "Charity weekend" has the theme "Bramble"
    And the profile "Charity weekend" is in use
    When I switch to the profile "Main"
    Then the theme "Marquee" is on stream
