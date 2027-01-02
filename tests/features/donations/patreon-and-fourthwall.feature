Feature: Members on Patreon and Fourthwall

  Background:
    Given Patreon can be connected in this version
    And Fourthwall can be connected in this version

  @core @80/new-paid-patron
  Scenario: A new paid patron plays my Membership alert, and the next month plays nothing
    Given Patreon is connected
    And I have the rule "Thanks", with:
      | what        | is                       |
      | Starts from | A member pays again      |
      | Does        | Say "Thank you!" in chat |
    When Rookwood joins "Gold" on Patreon for £10.00
    Then Rookwood's membership alert plays with "Gold"
    And nothing is said in chat
    When 28 days pass
    And Rookwood pays £10.00 on Patreon for "the next month"
    Then no alert plays
    And ShowSteward says "Thank you!" in chat
    And Patreon's recent events are:
      | who      | amount | for              | why it was only listed |
      | Rookwood | £10.00 | the next month   | No alert for renewals  |
      | Rookwood | £10.00 | a new membership |                        |

  @core @donations/patron-pays-after-failing
  Scenario: A payment that failed and then goes through is a renewal like any other
    Given Patreon is connected
    And I have the rule "Thanks", with:
      | what        | is                       |
      | Starts from | A member pays again      |
      | Does        | Say "Thank you!" in chat |
    And Rookwood joined "Gold" on Patreon for £10.00
    When 28 days pass
    And Rookwood's payment fails on Patreon
    Then nothing is said in chat
    And Patreon's recent events are:
      | who      | amount | for              |
      | Rookwood | £10.00 | a new membership |
    When Rookwood pays £10.00 on Patreon for "the next month"
    Then no alert plays
    And ShowSteward says "Thank you!" in chat
    And Patreon's recent events are:
      | who      | amount | for              | why it was only listed |
      | Rookwood | £10.00 | the next month   | No alert for renewals  |
      | Rookwood | £10.00 | a new membership |                        |

  @core @80/hide-supporter-names
  Scenario: Patrons whose names aren't shown
    Given Patreon is connected
    And SubSam asked Patreon to keep them private
    When SubSam joins "Silver" on Patreon for £5.00
    Then somebody's membership alert plays with "Silver"
    And viewers see "Anonymous"
    When all the alerts have played
    And I change my Patreon settings to:
      | setting                | is |
      | Hide supporters' names | on |
    And Rookwood joins "Gold" on Patreon for £10.00
    Then somebody's membership alert plays with "Gold"
    And viewers see "Someone"
    And Rookwood isn't in Patreon's recent events
    And Patreon's recent events are:
      | who       | amount | for              |
      | Someone   | £10.00 | a new membership |
      | Anonymous | £5.00  | a new membership |

  @core @donations/membership-changes
  Scenario Outline: A member who changes is noted, with no alert
    Given <service> is connected
    And Rookwood joined "Silver" on <service> for £5.00
    When <what happens>
    Then <service>'s recent events say "<words>"
    And no alert plays

    Examples:
      | service    | what happens                             | words                               |
      | Patreon    | Rookwood moves to "Gold" on Patreon      | Rookwood moved up to Gold           |
      | Patreon    | Rookwood moves to "Bronze" on Patreon    | Rookwood moved down to Bronze       |
      | Patreon    | Rookwood cancels on Patreon              | Rookwood cancelled their membership |
      | Fourthwall | Rookwood moves to "Gold" on Fourthwall   | Rookwood moved up to Gold           |
      | Fourthwall | Rookwood cancels on Fourthwall           | Rookwood cancelled their membership |
      | Fourthwall | Rookwood's time on Fourthwall runs out   | Rookwood's membership ended         |

  @core @donations/fourthwall-gift-draws
  Scenario: Gift draws are listed with their winners
    Given Fourthwall is connected
    When a draw for 5 "Hoodie" starts on Fourthwall
    Then Fourthwall's recent events say "A gift draw started for Hoodie × 5"
    When Kettle_Kat and SubSam win the draw for "Hoodie" on Fourthwall
    Then Fourthwall's recent events say "Kettle_Kat and SubSam won Hoodie"
    When nobody wins the draw for "Hoodie" on Fourthwall
    Then Fourthwall's recent events say "The gift draw for Hoodie ended with no winner"
    And no alert plays

  @core @80/missed-read-back-at-start
  Scenario: Patreon had stopped sending, and is told to send again
    Given Patreon is connected
    And I closed ShowSteward
    And Patreon stopped sending, because the relay couldn't be reached
    When I start ShowSteward
    And 1 minute passes
    Then Patreon's recent events say "Patreon had stopped sending to ShowSteward, and was told to send again"
    When Rookwood joins "Gold" on Patreon for £10.00
    Then Rookwood's membership alert plays with "Gold"

  @core @donations/fourthwall-missed-at-start
  Scenario: A donation Fourthwall never sent is found when I start
    Given Fourthwall is connected
    And I closed ShowSteward
    And Kettle_Kat donated £7.50 on Fourthwall
    And Fourthwall didn't send it
    When 15 minutes pass
    And I start ShowSteward
    Then no alert plays
    And Fourthwall's recent events are:
      | who        | amount | why it was only listed               |
      | Kettle_Kat | £7.50  | Fourthwall didn't send it at the time |

  @core @80/patron-role
  Scenario: A viewer who is my patron has the Patron role for as long as the patron pays
    Given Rookwood joined "Gold" on Patreon for £10.00
    And SubSam joined "Gold" on Patreon for £10.00
    When I link Kettle_Kat to Rookwood on Patreon
    Then Kettle_Kat has the role "Patron"
    When I link Kettle_Kat to SubSam on Patreon
    Then Kettle_Kat is linked only to SubSam on Patreon
    When SubSam's payment fails on Patreon
    Then Kettle_Kat doesn't have the role "Patron"
    When SubSam pays £10.00 on Patreon for "the next month"
    Then Kettle_Kat has the role "Patron"
    When SubSam cancels on Patreon
    Then Kettle_Kat doesn't have the role "Patron"
    And Kettle_Kat is linked to nobody on Patreon
    And Patreon's recent events say "SubSam cancelled their membership"

  @core @donations/my-own-patron-role @donations/disconnect-takes-roles
  Scenario: I have a role called Patron already, and disconnecting Patreon takes it off my viewers
    Given I have the role "Patron"
    And Rookwood joined "Gold" on Patreon for £10.00
    When I link Kettle_Kat to Rookwood on Patreon
    Then Kettle_Kat has the role "Patron"
    And I have 1 role called "Patron"
    When I disconnect Patreon
    Then Kettle_Kat doesn't have the role "Patron"
    And ShowSteward has forgotten who my members are on Patreon
    And Patreon's recent events are:
      | who      | amount | for              |
      | Rookwood | £10.00 | a new membership |

  @core @donations/fourthwall-member-role
  Scenario: The same for a member on Fourthwall
    Given Rookwood joined "Gold" on Fourthwall for £10.00
    When I link Kettle_Kat to Rookwood on Fourthwall
    Then Kettle_Kat has the role "Fourthwall member"
    When Rookwood's time on Fourthwall runs out
    Then Kettle_Kat doesn't have the role "Fourthwall member"
    And Kettle_Kat is linked to nobody on Fourthwall

  @screen @donations/link-from-viewer-card
  Scenario: Linking and unlinking on the viewer's card
    Given Rookwood joined "Gold" on Patreon for £10.00
    When I open Kettle_Kat's card
    And I press "Link to a patron or member"
    And I choose "Rookwood"
    Then I am told "Linked Kettle_Kat to Rookwood on Patreon"
    And the page says "Patron on Patreon: Rookwood, Gold. Has the Patron role while they pay."
    When I press "Unlink"
    Then I am told "Unlinked. Kettle_Kat no longer has the Patron role."
    And the page says "Not linked"
    And Kettle_Kat doesn't have the role "Patron"

  @screen @donations/patreon-page-by-itself
  Scenario: The Patreon page follows the sign-in, and says when Patreon was told to send again
    Given Patreon isn't connected
    And I am on the Patreon page
    When I press "Sign in with Patreon"
    Then the page says "Finish signing in on Patreon"
    When I sign in to Patreon as "Kettle builds"
    Then the page says:
      | words         |
      | Connected     |
      | Kettle builds |
    When Patreon had stopped sending, and was told to send again
    And I open the Patreon page
    Then the page says "Patreon is sending again"

  @screen @donations/fourthwall-streamlabs-note
  Scenario: The Fourthwall page has my shop's name, and a note about Streamlabs, once
    Given I am on the Fourthwall page
    When I sign in to Fourthwall as "Rookwood Merch"
    Then the page says:
      | words                                      |
      | Connected                                  |
      | Rookwood Merch                             |
      | Fourthwall may be sending to Streamlabs too |
    When I press "Got it"
    Then the page doesn't say "Fourthwall may be sending to Streamlabs too"
    When I go to another page and come back
    Then the page doesn't say "Fourthwall may be sending to Streamlabs too"

  @core @donations/fourthwall-choices-kept
  Scenario: The note stays away after a restart, and my smallest amount is kept
    Given Fourthwall is connected
    When I change my Fourthwall settings to:
      | setting                                     | is     |
      | Fourthwall may be sending to Streamlabs too | Got it |
      | Smallest amount that plays an alert         | £2.00  |
    And ShowSteward restarts
    Then my Fourthwall settings are:
      | setting                                     | is     |
      | Fourthwall may be sending to Streamlabs too | Got it |
      | Smallest amount that plays an alert         | £2.00  |
