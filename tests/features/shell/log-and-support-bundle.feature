Feature: The log, and a support bundle for somebody helping me

  @screen @32b/recent-log
  Scenario: I read the log and copy it
    Given ShowSteward has logged 20 lines, 2 of them warnings
    When I open the Diagnostics page
    Then the list "Recent log" has 2 lines
    When I press "Everything"
    Then the list "Recent log" has 20 lines
    And the newest line is at the top
    When I press "Copy"
    Then I am told "Log copied"
    And I have copied the 20 lines of the log
    When I press "Open log folder"
    Then the folder with ShowSteward's logs opens on my PC

  @screen @shell/recent-log-empty
  Scenario: Nothing has gone wrong
    Given ShowSteward has logged 18 lines, 0 of them warnings
    When I open the Diagnostics page
    Then the page says "No warnings or problems since ShowSteward started."

  @screen @32b/support-bundle
  Scenario: I make a support bundle, once I have chosen a folder it can go in
    Given I am on the Diagnostics page
    When I press "Create a support bundle"
    And I close the window that opens without choosing
    Then no support bundle is made
    And I am told nothing
    When I press "Create bundle"
    And I save it in the folder "Locked", which can't be written
    Then no support bundle is made
    And I am told "Could not save the support bundle"
    When I press "Create a support bundle"
    And I save it in the folder "Desktop" as "bundle.zip"
    Then I am told "Support bundle saved to Desktop"
    When I press "Show it"
    Then the folder "Desktop" opens on my PC, with the file chosen
    When I press "Create a support bundle"
    And I save it in the folder "Desktop" as "bundle.zip"
    Then I am told "Support bundle saved to Desktop"

  @core @shell/no-viewers-in-bundle @shell/what-a-bundle-holds @shell/bundle-goes-nowhere
  Scenario: A support bundle is one file on my PC, with my settings and none of my viewers
    Given these are about Kettle_Kat:
      | what                                                    |
      | 250 Coins                                               |
      | a quote                                                 |
      | a follow                                                |
      | a donation of £5.00 on Ko-fi                            |
      | the last use of the command !lurk                       |
      | the last change of the counter Deaths                   |
      | a place on the list of who can never enter my giveaways |
    And ShowSteward has warned that a rule couldn't switch scene in OBS
    When I save a "support bundle"
    Then the file "support bundle" is one zip file
    And the file "support bundle" has:
      | file                     | what                  |
      | showsteward-support.json | the checks            |
      | showsteward-support.json | the command !lurk     |
      | showsteward-support.json | the counter Deaths    |
      | recent-log.txt           | the warning about OBS |
    And the file "support bundle" has none of these:
      | words                        |
      | Kettle_Kat                   |
      | her name as Twitch writes it |
      | her number on Twitch         |
    And nothing is sent to Twitch

  @core @shell/no-keys-in-bundle
  Scenario: A support bundle leaves out everything that is secret
    Given these have been used, and are in ShowSteward's log:
      | secret                             |
      | my Twitch sign-in                  |
      | OBS's password                     |
      | the address of my Discord webhook  |
      | the key in my Throne link          |
      | the key in my Buy Me a Coffee link |
      | a key in a rule's web request      |
      | my e-mail address                  |
      | my user name in Windows            |
    When I save a "support bundle"
    Then the file "support bundle" has none of these:
      | words                              |
      | my Twitch sign-in                  |
      | OBS's password                     |
      | the address of my Discord webhook  |
      | the key in my Throne link          |
      | the key in my Buy Me a Coffee link |
      | a key in a rule's web request      |
      | my e-mail address                  |
      | my user name in Windows            |
